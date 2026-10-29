# Foreman

Autonomous build agent for One Academy. It works through `docs/modules/` phase by phase. For each module it runs a Claude Code **Builder** session, then automated gates, then a read-only **Reviewer** session, and merges into `develop` only what passes. It reports and takes commands over Telegram.

The procedure it follows: [`docs/agent/foreman-sop.md`](../../docs/agent/foreman-sop.md).

## Files

| File | Purpose |
|---|---|
| `foreman.py` | CLI and main loop: selection, pre-flight, attempts, gates, review, merge, approvals, budgets |
| `sessions.py` | Builder and Reviewer sessions on the Claude Agent SDK, with structured reports and JSONL transcripts |
| `guard.py` | `PreToolUse` hook enforcing the SOP authority matrix (blocked commands, protected and secret files) |
| `gitops.py` | branches, commits, merges, tags, gate commands |
| `notify.py` | Telegram notifications and remote commands |
| `state.py` | `state.json` and the command queue |
| `plan.yaml` | module order, dependencies, decisions, notes, gates, limits (founder-owned) |
| `prompts/` | Builder and Reviewer prompt templates (founder-owned) |
| `deploy/` | launchd (Mac) and systemd (Linux VM) service definitions |

## Setup

```bash
cd tools/foreman
cp .env.example .env            # Telegram token + chat id (+ CLAUDE_CODE_OAUTH_TOKEN on a headless server)
claude                          # once, on a Mac: log in with your Claude Pro/Max account
uv sync                         # installs claude-agent-sdk, httpx, pyyaml, python-dotenv
uv run foreman.py init          # git repo + develop branch (only if missing)
uv run foreman.py dry-run       # checks everything, previews the first Builder prompt, no Claude calls
uv run foreman.py run           # start (or install the launchd/systemd service from deploy/)
```

## Commands

Locally: `uv run foreman.py <command>`. On Telegram: `/<command>` from the configured chat.

| Command | Effect |
|---|---|
| `status` | per-phase module status and cost |
| `human` | open human checklist items and blockers |
| `pause` / `resume` / `stop` | control the loop at the next checkpoint |
| `approve <phase-or-module>` | pass a phase gate (`1a`) or a module merge approval (`13`) |
| `retry <module>` | reset a failed or blocked module |

## Cost

Foreman runs on your **Claude Pro/Max subscription** (`auth: subscription` in `plan.yaml`): no per-token bill, and it strips any `ANTHROPIC_API_KEY` from its environment so it can't fall back to API billing. Usage counts against your plan's limits. When a limit is hit, Foreman pauses (`usage_limit_wait_min`) and continues later without using up an attempt. The only other possible cost is an always-on server if you don't run it on your Mac.

## Safety summary

- Builders work only on `module/*` branches. Only Foreman merges, into `develop`, never `main`. Pushing is off unless `push_after_merge: true`.
- The guard blocks push/merge/rebase/reset --hard, Terraform beyond fmt/validate, the AWS and GitHub CLIs, ssh, sudo, curl-to-shell, recursive deletes outside the repo, live Razorpay keys, and writes to secrets, `docs/brd.txt`, `docs/decisions.md`, `docs/agent/` and `tools/foreman/`.
- Per-module and per-day cost limits, max attempts, max turns and session timeouts are set in `plan.yaml`.
- Every phase ends at a founder approval. Pending decisions block the modules that need them.
