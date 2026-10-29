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
cp .env.example .env
uv sync
uv run foreman.py auth-check
uv run foreman.py init
uv run foreman.py dry-run
```

1. `cp`: then fill in the Telegram token and chat id (plus `CLAUDE_CODE_OAUTH_TOKEN` on a headless server).
2. `uv sync`: installs claude-agent-sdk (which bundles Claude Code), httpx, pyyaml and python-dotenv.
3. `auth-check`: confirms the sessions will use your Claude Pro/Max login (`method: claude.ai`). If you're not logged in, log in to Claude Code once on this machine.
4. `init`: creates the git repo and `develop` branch, only if they're missing.
5. `dry-run`: checks everything and previews the first Builder prompt, without using Claude.

Then start Foreman as described in the next section.

## Starting and stopping

**Check first that it isn't already running.** Two copies would build the same module at once.

```bash
pgrep -fl "foreman.py run"
```

It prints a line if Foreman is running, and nothing if not.

**Start (in a Terminal window you keep open):**

```bash
cd ~/Desktop/one-academy/tools/foreman
export PATH="$HOME/.orbstack/bin:/opt/homebrew/bin:$PATH"
caffeinate -is uv run foreman.py run
```

The `export` line puts Docker (OrbStack) and uv on the PATH. `caffeinate` keeps the Mac awake while Foreman runs. Don't paste commands with trailing `# comments` into zsh: by default it doesn't treat them as comments.

Foreman sends "Foreman started" to Telegram and resumes from `state.json` where it left off. If a module was mid-attempt, that attempt restarts on the same branch.

**Stop:**

| How | When it stops |
|---|---|
| `uv run foreman.py stop` or `/stop` on Telegram | after the current step finishes (cleanest) |
| `uv run foreman.py pause` / `/pause`, later `resume` | waits instead of exiting |
| Ctrl+C in the Foreman window | immediately. The current attempt's work stays uncommitted on the module branch: commit it (`git add -A && git commit -m "module NN: work in progress"`) before starting again, or Foreman reports an unclean tree |

**Keep it running without a Terminal window (launchd, optional).** It restarts if Foreman crashes and starts again at login. The Mac must still stay awake and plugged in.

```bash
sed -e "s|/Users/YOU|$HOME|g" -e "s|/opt/homebrew/bin/uv|$(which uv)|" \
    -e "s|<string>/opt/homebrew/bin:|<string>$HOME/.orbstack/bin:/opt/homebrew/bin:|" \
    ~/Desktop/one-academy/tools/foreman/deploy/com.oneacademy.foreman.plist \
    > ~/Library/LaunchAgents/com.oneacademy.foreman.plist
launchctl load ~/Library/LaunchAgents/com.oneacademy.foreman.plist
```

Stop it with:

```bash
launchctl unload ~/Library/LaunchAgents/com.oneacademy.foreman.plist
```

On a Linux server, use `deploy/foreman.service` with systemd instead.

**See what it's doing:**

| How | Shows |
|---|---|
| Telegram `/status`, `/human` | module progress and usage; anything waiting on you. Foreman also messages you at every milestone |
| The Terminal window running Foreman | Foreman's own log: module starts, attempts, gates, notifications (quiet while a Builder works) |
| `uv run foreman.py watch` in a second Terminal | the current Builder or Reviewer session, live and readable: 💬 what it says, 🔧 each tool call, ⚠️ errors, 🏁 session end. Ctrl+C exits the viewer only; Foreman keeps running |
| `uv run foreman.py status` | snapshot of every module's status and the usage so far |
| `git log --oneline develop..HEAD` (repo root) | the Builder's commits on the current module branch |

**Where to look:**

| What | Where |
|---|---|
| Foreman log | `runs/foreman.log` (launchd output also in `runs/launchd.*.log`) |
| Builder and Reviewer transcripts, reports, gate results | `runs/<module>/attempt-<n>-*` |
| Statuses, attempts, usage | `state.json`, or `uv run foreman.py status` |

## Commands

Locally: `uv run foreman.py <command>`. On Telegram: `/<command>` from the configured chat.

| Command | Effect |
|---|---|
| `run` | start the loop (see above) |
| `dry-run` | check tools, git, login and Telegram; preview the next Builder prompt; no Claude usage |
| `auth-check` | show which Claude login the sessions will use (should be `claude.ai`, your subscription) |
| `watch` | follow the current Builder or Reviewer session live, in readable form (local only) |
| `init` | make the repo a git repo with a `develop` branch, if it isn't already |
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
