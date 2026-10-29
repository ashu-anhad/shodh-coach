# SOP: Foreman, the autonomous build agent

**Version:** 1.0 (30 October 2026)
**Owner:** founder (approver)
**Applies to:** every unattended build run of One Academy driven by `tools/foreman/`

Foreman is a Python program that works through the module guides in `docs/modules/` phase by phase. It never writes code itself. For each module it starts a Claude Code session (the **Builder**) to implement the guide. Then it runs objective checks, starts a second, read-only Claude Code session (the **Reviewer**) to verify the guide's "Done when" list, and merges only work that passes. It stops at defined human gates and reports to the founder over Telegram, so the build can be monitored and approved from a phone.

## 1. Roles

| Role | Who | Responsibilities |
|---|---|---|
| **Founder** | you | answers human gates (approvals, decisions, accounts, secrets), reviews phase summaries, handles anything marked "needs human" |
| **Foreman** | `tools/foreman/foreman.py` | picks the next module, prepares the branch, starts sessions, runs gates, merges, records state, enforces budgets and guardrails, notifies, obeys commands |
| **Builder** | Claude Code session (Agent SDK) | implements one module guide on its own branch, writes tests, commits, returns a structured report |
| **Reviewer** | separate Claude Code session, no write tools | checks each "Done when" item against code, tests and docs, returns a structured verdict with evidence |

## 2. Authority matrix

| Action | Builder | Reviewer | Foreman | Founder only |
|---|---|---|---|---|
| Read any file in the repo | ✅ | ✅ | ✅ | |
| Create or edit code, tests, migrations, module docs | ✅ (own branch) | ❌ | ❌ | |
| Edit `docs/brd.txt`, `docs/decisions.md`, `docs/agent/*`, `tools/foreman/*` | ❌ | ❌ | state files only | ✅ |
| Run local commands: tests, linters, builds, Docker Compose, migrations on the local DB | ✅ | ✅ (read-only intent) | ✅ (gates) | |
| `git add` / `git commit` on `module/*` branch | ✅ | ❌ | ✅ | |
| Merge into `develop`, tag modules | ❌ | ❌ | ✅ after gates pass | |
| Push to GitHub | ❌ | ❌ | only if `push_after_merge: true` | |
| Anything touching `main`, production, live payment keys | ❌ | ❌ | ❌ | ✅ |
| AWS / Terraform / cloud resource creation or deletion | ❌ | ❌ | ❌ | ✅ |
| Spend beyond configured budgets | ❌ | ❌ | ❌ (pauses) | ✅ (raises limits) |
| Decide a pending item in `docs/decisions.md` | ❌ (may recommend) | ❌ | ❌ (blocks) | ✅ |
| Change scope of a module | ❌ (may propose) | ❌ | ❌ | ✅ |

Guardrails are enforced in code, not only in prompts: a `PreToolUse` hook denies forbidden shell commands (git push/merge/rebase/reset --hard, terraform apply/destroy, aws, ssh, sudo, gh, piping curl into a shell, recursive deletes outside the repo) and any write outside the repo, to protected files, or to secret files (`.env`, keys).

## 3. Prerequisites before the first run

1. Software from `docs/software-requirements.md` (day 1 section) installed on the machine that runs Foreman.
2. The repo is a git repository with a `develop` branch: `uv run foreman.py init` creates it if missing.
3. Claude access through the founder's **Claude Pro/Max subscription** (`auth: subscription` in `plan.yaml`, the default): Claude Code logged in on that machine, or a `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token` in `tools/foreman/.env` for a headless server. Foreman removes any `ANTHROPIC_API_KEY` from its environment so sessions can't switch to pay-per-use billing. (`auth: api_key` is available if per-token API billing is ever preferred.) Check that your plan's current terms allow this use of Claude Code through the Agent SDK.
4. `tools/foreman/.env` filled in from `.env.example`: Telegram bot token and chat ID (recommended), budgets if different from defaults.
5. Pending decisions that block early modules are decided in `docs/decisions.md`, at least local file storage (S3 vs MinIO, blocks modules 00 and 05).
6. Optional for live verification: account keys in `api/.env` (Google OAuth, Mux, Razorpay test keys). Without them the Builder uses mocks and lists live checks as human items.
7. `uv run foreman.py dry-run` passes: it checks tools, git state, credentials, notifier and shows the first module and prompt without calling Claude.

**Where to run it.** Foreman must run on a machine that stays on. Options:
- **Your Mac:** run under `launchd` (plist in `tools/foreman/deploy/`) with `caffeinate`, plugged in, sleep disabled. Stops if the Mac sleeps or shuts down.
- **A small cloud VM (recommended for true unattended runs):** Ubuntu with the day 1 software, the repo cloned, Foreman under `systemd` (unit in `tools/foreman/deploy/`). Keep Docker on the VM for the local database during tests.

## 4. Module lifecycle

```
PENDING ──deps done──▶ READY ──start──▶ IN_PROGRESS ──builder done──▶ VERIFYING
   ▲                                        │  ▲                          │
   │                                 blocked│  │retry (≤ max_attempts)    │gates + review pass
   │                                        ▼  │                          ▼
   │                               BLOCKED_ON_HUMAN ◀──── fail ─────── (approval needed?)
   │                                        │                      yes │        │ no
   │                               founder resolves                    ▼        ▼
   └──────────────── /retry ◀── FAILED                       AWAITING_APPROVAL ─▶ DONE
                                                              (/approve <id>)    (merged, tagged)
```

A **phase** moves to the next only after every module in it is DONE **and** the founder approves the phase (`/approve 1a`).

## 5. Standard procedure per module

1. **Select.** Take the first module in plan order (`tools/foreman/plan.yaml`) whose status is PENDING/READY, whose dependencies are DONE, and whose phase is open.
2. **Pre-flight.**
   - Working tree is clean; otherwise stop and notify.
   - No blocking decision is pending in `docs/decisions.md` for this module; otherwise BLOCKED_ON_HUMAN.
   - Daily and module budgets have room; otherwise pause and notify.
3. **Branch.** Create or reuse `module/<id>-<slug>` from `develop`.
4. **Build.** Start the Builder with the builder prompt (`tools/foreman/prompts/builder.md`): the guide path, CLAUDE.md rules, this SOP's limits, feedback from any earlier attempt, and the report schema. The Builder:
   - reads the guide, CLAUDE.md and the code so far
   - implements the guide's steps in order, inside the module's scope
   - writes the tests the guide lists and runs them
   - commits on the module branch with messages `module <id>: <what>`
   - never decides pending decisions or changes scope; it reports them instead
   - returns a structured report: status (`complete` / `partial` / `blocked`), done-when items it believes are met, tests run, human items, blockers, proposed decisions
5. **Commit leftovers.** Foreman commits any uncommitted changes the Builder left.
6. **Automated gates.** Foreman runs, in the repo:
   - the module branch has commits beyond `develop`
   - `make lint`
   - `make test`
   - extra gate commands for the module from `plan.yaml`
   Each gate is pass/fail with the last lines of output kept.
7. **Review.** Start the Reviewer (no write tools) with the reviewer prompt: the guide, the gate results and the Builder's report. It checks every "Done when" item and the module's Tests section, marking each `met`, `not_met` or `needs_human` (needs a live account, a real device, or a business action) with evidence (file paths, test names, command output).
8. **Decide.**
   - **Pass** = all gates pass and no `not_met` items. `needs_human` items go to the module's human checklist and don't block.
   - **Fail** = anything else. Foreman builds feedback from failed gates and `not_met` items and repeats from step 4 on the same branch, up to `max_attempts` (default 3).
   - After the last failed attempt → FAILED, notify, continue with other modules that don't depend on it.
   - Builder status `blocked` → BLOCKED_ON_HUMAN with the blockers, notify.
9. **Approval (if configured).** Modules listed under `approval_before_merge` (module 13 by default) wait in AWAITING_APPROVAL with a summary until `/approve <id>`.
10. **Merge.** Foreman merges the branch into `develop` with `--no-ff`, tags `module-<id>-done`, marks DONE, records cost and human items, notifies, and pushes `develop` only if `push_after_merge: true`.

## 6. Human gates

Foreman always stops and asks the founder for:

| Gate | When |
|---|---|
| **Phase approval** | after the last module of each phase is DONE |
| **Pending decision** | a module lists a decision that is still "Pending" in `docs/decisions.md` |
| **Module approval** | modules in `approval_before_merge` (module 13: it touches deployment) |
| **Blocked** | the Builder reports `blocked` (missing account, secret, ambiguity, scope question) |
| **Failed** | a module fails all attempts |
| **Budget** | the daily or module budget is reached |
| **Unclean state** | uncommitted changes Foreman didn't create, merge conflict, git error |

Things Foreman never does on its own, whatever the guide says: create, modify or delete cloud resources; run `terraform apply`; use live payment keys; deploy to production; push to `main`; send real emails or messages to users. In module 13, the Builder writes Terraform, workflows and runbooks and validates them locally (`terraform fmt`, `terraform validate`); applying them is a founder task.

## 7. Budgets and limits (defaults in `plan.yaml`)

| Limit | Default | On breach |
|---|---|---|
| Attempts per module | 3 | FAILED |
| Cost per module (all attempts, estimate) | $30 | stop module → BLOCKED_ON_HUMAN |
| Cost per day (estimate) | $120 | pause until next day or `/resume` after raising the limit |
| Builder max turns per session | 300 | attempt ends; counts as an attempt |
| Reviewer max turns | 80 | attempt ends; counts as an attempt |
| Session wall-clock timeout | 150 min | attempt ends; counts as an attempt |

Costs are the Agent SDK's client-side estimates. On a subscription there is no per-token bill: the USD caps act as a throttle on how much plan usage Foreman consumes.

**Plan usage limits.** When a session fails because the subscription's usage limit is reached (rate-limit or usage-limit errors), Foreman gives the attempt back, notifies the founder, pauses for `usage_limit_wait_min` (default 60) and then continues. This never counts towards `max_attempts`.

## 8. Communication

**Notifications** (Telegram, or console only if not configured):
- module started, attempt failed (one line), module done (cost, human items), blocked/failed (reason), approval needed
- phase complete with a summary
- daily summary at 21:00 IST: modules done today, in progress, cost today and total, open human items

**Commands** (Telegram from the configured chat only, or `uv run foreman.py <command>` locally):

| Command | Effect |
|---|---|
| `/status` | current module, statuses, cost today and total |
| `/pause` | finish the current step, then wait |
| `/resume` | continue (also after budget pause, if limits were raised) |
| `/approve <phase-or-module>` | pass a phase gate (`1a`) or a module approval (`13`) |
| `/retry <module>` | reset a FAILED or BLOCKED module to READY (attempt counter reset) |
| `/human` | list open human checklist items across modules |
| `/stop` | stop after the current step and exit |

## 9. Records

| Record | Where |
|---|---|
| State (statuses, attempts, costs, human items) | `tools/foreman/state.json` |
| Session transcripts (one JSONL per session) | `tools/foreman/runs/<module>/attempt-<n>-builder.jsonl` / `-reviewer.jsonl` |
| Builder and Reviewer reports, gate results | `tools/foreman/runs/<module>/attempt-<n>-*.json` |
| Foreman log | `tools/foreman/runs/foreman.log` |
| Code history | branch `module/<id>-<slug>`, merge commit on `develop`, tag `module-<id>-done` |

## 10. Recovery

| Situation | Procedure |
|---|---|
| Foreman crashed or machine restarted | start it again; it resumes from `state.json`. A module that was IN_PROGRESS restarts its current attempt on the same branch |
| A merged module turns out broken | `git revert -m 1 <merge-commit>` on `develop`, then `/retry <id>` with notes added to the guide |
| Builder went off-scope | `/retry <id>` after adding a clarification under a "Notes for the Builder" heading in the module guide |
| Repeated failures on the same gate | read the attempt JSON files; fix the environment (Docker running? ports?) or the guide; `/retry` |
| Budget exhausted mid-module | raise the limit in `plan.yaml`, restart or `/resume` |

## 11. Founder's routine (about 5 minutes a day)

1. Read the daily summary.
2. Answer any approval or blocked notification.
3. Work through new human checklist items (`/human`): accounts, keys, real-device checks, business tasks.
4. At each phase gate: skim the phase summary and the `develop` diff, try the app locally or on staging, then `/approve <phase>`.

## 12. Changing this SOP

Only the founder edits this SOP, `plan.yaml` and the prompts. Foreman and its sessions are blocked from writing to `docs/agent/` and `tools/foreman/`. Record significant changes in `docs/decisions.md`.
