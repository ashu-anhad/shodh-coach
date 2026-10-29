#!/usr/bin/env python3
"""Foreman: builds One Academy module by module through Claude Code sessions.

Implements docs/agent/foreman-sop.md. Run from tools/foreman:

    uv run foreman.py dry-run          # check setup, show the next module and prompt (no Claude calls)
    uv run foreman.py run              # start the unattended loop
    uv run foreman.py status | human   # read state
    uv run foreman.py pause | resume | stop
    uv run foreman.py approve <phase-or-module> | retry <module>
    uv run foreman.py init             # make the repo a git repo with a develop branch
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

import yaml
from dotenv import dotenv_values, load_dotenv

import gitops
from notify import Notifier
from state import (AWAITING_APPROVAL, BLOCKED, DONE, FAILED, IN_PROGRESS, IST, PENDING, VERIFYING,
                   CommandQueue, State, today_ist)

HERE = Path(__file__).resolve().parent
RUNS = HERE / "runs"
log = logging.getLogger("foreman")


# ---------------------------------------------------------------- plan

class Plan:
    def __init__(self, path: Path):
        self.raw = yaml.safe_load(path.read_text())
        self.repo = (HERE / self.raw["repo_root"]).resolve()
        self.base = self.raw["integration_branch"]
        self.limits = self.raw["limits"]
        self.phases = self.raw["phases"]
        self.modules: dict[str, dict] = {}
        for phase in self.phases:
            for module in phase["modules"]:
                module.setdefault("deps", [])
                module["phase"] = phase
                self.modules[module["id"]] = module

    def branch(self, module: dict) -> str:
        return f"module/{Path(module['guide']).stem}"

    def gates(self, module: dict) -> list[str]:
        defaults = [] if module.get("skip_default_gates") else list(self.raw.get("default_gates", []))
        return defaults + list(module.get("gates") or [])


def pending_decisions(repo: Path, names: list[str]) -> list[str]:
    path = repo / "docs" / "decisions.md"
    if not names or not path.exists():
        return []
    rows = path.read_text().splitlines()
    return [n for n in names if any(n.lower() in r.lower() and "pending" in r.lower() for r in rows)]


USAGE_LIMIT = re.compile(r"http=429|rate.?limit|usage.?limit|limit (reached|exceeded)|quota|overloaded|http=529", re.I)


def is_usage_limit(ending: str) -> bool:
    return bool(USAGE_LIMIT.search(ending or ""))


def apply_auth(plan: "Plan") -> str:
    """With `auth: subscription`, strip API credentials so sessions can only use the Claude plan login."""
    mode = plan.raw.get("auth", "subscription")
    if mode == "subscription":
        for var in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"):
            os.environ.pop(var, None)
        if not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
            os.environ.pop("CLAUDE_CODE_OAUTH_TOKEN", None)
    return mode


def missing_accounts(repo: Path, keys: list[str]) -> list[str]:
    env = {**dotenv_values(repo / "api" / ".env"), **os.environ} if (repo / "api" / ".env").exists() else dict(os.environ)
    return [k for k in keys if not env.get(k)]


# ---------------------------------------------------------------- orchestrator

class Foreman:
    def __init__(self, plan: Plan):
        self.plan = plan
        self.state = State(HERE / "state.json")
        self.queue = CommandQueue(HERE / "commands.jsonl")
        self.notifier = Notifier(os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID"))

    # ---- helpers
    def audit(self, line: str) -> None:
        log.warning("GUARD %s", line)

    def save(self) -> None:
        self.state.save()

    def session_budget(self, ms: dict) -> float:
        module_left = self.plan.limits["module_budget_usd"] - ms["cost_since_retry"]
        day_left = self.plan.limits["daily_budget_usd"] - self.state.cost_today()
        return round(min(module_left, day_left), 2)

    def status_text(self) -> str:
        lines = [f"One Academy build · {datetime.now(IST):%d %b %H:%M} IST"]
        if self.state.data["paused"]:
            lines.append("⏸ paused")
        for phase in self.plan.phases:
            parts = []
            for m in phase["modules"]:
                ms = self.state.module(m["id"])
                icon = {DONE: "✅", IN_PROGRESS: "🔨", VERIFYING: "🔎", BLOCKED: "⛔", FAILED: "❌",
                        AWAITING_APPROVAL: "🟡", PENDING: "·"}.get(ms["status"], "?")
                parts.append(f"{m['id']}{icon}")
            approved = " (approved)" if phase["id"] in self.state.data["approved_phases"] else ""
            lines.append(f"Phase {phase['id']}{approved}: " + " ".join(parts))
        cost = self.state.data["cost"]
        lines.append(f"Cost today ${self.state.cost_today():.2f} / ${self.plan.limits['daily_budget_usd']}, "
                     f"total ${cost['total']:.2f}")
        return "\n".join(lines)

    def human_text(self) -> str:
        lines = []
        for mid, ms in self.state.data["modules"].items():
            items = ms.get("blockers", []) + ms.get("human_items", [])
            if items:
                lines.append(f"Module {mid} ({ms['status']}):")
                lines += [f"  • {i}" for i in items]
        return "\n".join(lines) or "No open human items."

    # ---- commands
    async def on_remote_command(self, cmd: str, arg: str | None) -> None:
        if cmd == "status":
            await self.notifier.send(self.status_text())
        elif cmd == "human":
            await self.notifier.send(self.human_text())
        elif cmd == "help":
            await self.notifier.send("/status /human /pause /resume /stop /approve <phase|module> /retry <module>")
        else:
            self.queue.put(cmd, arg, source="telegram")
            await self.notifier.send(f"Queued: {cmd} {arg or ''}. Applied at the next checkpoint.")

    async def apply_commands(self) -> None:
        for c in self.queue.drain():
            cmd, arg = c["command"], c.get("arg")
            log.info("command %s %s from %s", cmd, arg or "", c.get("source"))
            if cmd == "pause":
                self.state.data["paused"] = True
                await self.notifier.send("Paused.")
            elif cmd == "resume":
                self.state.data["paused"] = False
                await self.notifier.send("Resumed.")
            elif cmd == "stop":
                self.state.data["stop"] = True
                await self.notifier.send("Stopping after the current step.")
            elif cmd == "approve" and arg:
                await self.approve(arg)
            elif cmd == "retry" and arg in self.plan.modules:
                ms = self.state.module(arg)
                ms.update(status=PENDING, attempts=0, cost_since_retry=0.0, blockers=[])
                self.state.log_event(arg, "retry requested")
                await self.notifier.send(f"Module {arg} reset to pending.")
            else:
                await self.notifier.send(f"Ignored command: {cmd} {arg or ''}")
        self.save()

    async def approve(self, target: str) -> None:
        phase_ids = [p["id"] for p in self.plan.phases]
        if target in phase_ids:
            if target not in self.state.data["approved_phases"]:
                self.state.data["approved_phases"].append(target)
            await self.notifier.send(f"Phase {target} approved.")
        elif target in self.plan.modules and self.state.module(target)["status"] == AWAITING_APPROVAL:
            self.state.module(target)["approved"] = True
            await self.notifier.send(f"Module {target} approved for merge.")
        else:
            await self.notifier.send(f"Nothing to approve for '{target}'.")

    # ---- selection
    def next_step(self):
        approved = self.state.data["approved_phases"]
        for idx, phase in enumerate(self.plan.phases):
            if idx > 0 and self.plan.phases[idx - 1]["id"] not in approved:
                return "wait", f"phase {self.plan.phases[idx - 1]['id']} awaits approval"
            mods = phase["modules"]
            for m in mods:
                ms = self.state.module(m["id"])
                if ms["status"] == AWAITING_APPROVAL and ms.get("approved"):
                    return "merge", m
            for m in mods:
                ms = self.state.module(m["id"])
                deps_done = all(self.state.module(d)["status"] == DONE for d in m["deps"])
                if ms["status"] in (PENDING, IN_PROGRESS, VERIFYING) and deps_done:
                    return "module", m
            if all(self.state.module(m["id"])["status"] == DONE for m in mods):
                if phase["id"] not in approved:
                    return "phase_gate", phase
                continue
            return "wait", "remaining modules are blocked, failed, awaiting approval or waiting on dependencies"
        return "done", None

    # ---- module procedure (SOP section 5)
    async def block(self, m: dict, reasons: list[str]) -> None:
        ms = self.state.module(m["id"])
        ms["status"] = BLOCKED
        ms["blockers"] = reasons
        self.state.log_event(m["id"], "blocked: " + "; ".join(reasons))
        self.save()
        await self.notifier.send(f"⛔ Module {m['id']} blocked:\n" + "\n".join(f"• {r}" for r in reasons)
                                 + f"\nFix, then /retry {m['id']}")

    async def wait_for_usage_limit(self, m: dict, ending: str) -> None:
        """Plan usage limit hit: give the attempt back and pause until the limit window has passed."""
        ms = self.state.module(m["id"])
        ms["attempts"] = max(ms["attempts"] - 1, 0)
        ms["status"] = IN_PROGRESS
        minutes = self.plan.raw.get("usage_limit_wait_min", 60)
        until = datetime.now(IST).timestamp() + minutes * 60
        self.state.data["limit_until"] = until
        self.state.log_event(m["id"], f"usage limit reached ({ending}); waiting {minutes} min")
        self.save()
        await self.notifier.send(f"⏳ Claude plan usage limit reached during module {m['id']}. "
                                 f"Pausing {minutes} min, then continuing. No attempt was used.")

    async def process_module(self, m: dict) -> None:
        plan, mid = self.plan, m["id"]
        ms = self.state.module(mid)
        repo = plan.repo

        # 2. pre-flight
        if not gitops.is_clean(repo):
            return await self.block(m, ["The working tree has uncommitted changes Foreman didn't make. Commit or stash them."])
        decisions = pending_decisions(repo, m.get("decisions", []))
        if decisions:
            return await self.block(m, [f"Decide '{d}' in docs/decisions.md (still pending)" for d in decisions])
        accounts = missing_accounts(repo, m.get("accounts", []))

        # 3. branch
        branch = plan.branch(m)
        gitops.checkout_module_branch(repo, branch, plan.base)
        if ms["status"] == PENDING:
            await self.notifier.send(f"🔨 Starting module {mid}: {Path(m['guide']).stem}")
        ms.update(status=IN_PROGRESS, branch=branch)
        self.save()

        run_dir = RUNS / mid
        run_dir.mkdir(parents=True, exist_ok=True)
        while ms["attempts"] < plan.limits["max_attempts"]:
            await self.apply_commands()
            if self.state.data["paused"] or self.state.data["stop"]:
                return
            budget = self.session_budget(ms)
            if budget < 1:
                return await self.block(m, [f"Budget reached (module ${ms['cost_since_retry']:.2f}, "
                                            f"today ${self.state.cost_today():.2f}). Raise limits in plan.yaml."])
            ms["attempts"] += 1
            attempt = ms["attempts"]
            ms["status"] = IN_PROGRESS
            self.state.log_event(mid, f"attempt {attempt} started")
            self.save()

            # 4. build
            from sessions import run_builder, run_reviewer  # imported lazily so dry-run works without the SDK
            try:
                report, cost, ending = await run_builder(plan, m, attempt, ms.get("feedback", ""), accounts,
                                                         budget, run_dir, self.audit)
            except Exception as exc:  # SDK/CLI/auth failures count as a failed attempt, not a crash
                log.exception("builder session error")
                report, cost, ending = None, 0.0, f"session error: {exc}"
            self.state.add_cost(mid, cost)
            (run_dir / f"attempt-{attempt}-builder.json").write_text(json.dumps(report, indent=2))
            if report is None and is_usage_limit(ending):
                return await self.wait_for_usage_limit(m, ending)
            if report is None:
                ms["feedback"] = f"The previous Builder session ended without a report ({ending}). Work in smaller steps and finish with the report."
                self.state.log_event(mid, f"attempt {attempt}: builder ended without report ({ending})")
                self.save()
                await self.notifier.send(f"↻ Module {mid} attempt {attempt}: no Builder report ({ending})")
                continue
            if report.get("status") == "blocked":
                ms["human_items"] = report.get("human_items", [])
                return await self.block(m, report.get("blockers") or ["Builder reported blocked without details"])

            # 5-6. commit leftovers, automated gates
            gitops.commit_all(repo, f"module {mid}: remaining Builder changes (attempt {attempt})")
            gates = [{"cmd": f"commits beyond {plan.base}", "ok": gitops.has_commits_beyond(repo, plan.base), "tail": ""}]
            gates += gitops.run_gates(repo, plan.gates(m), plan.limits["gate_timeout_min"] * 60)
            (run_dir / f"attempt-{attempt}-gates.json").write_text(json.dumps(gates, indent=2))

            # 7. review
            ms["status"] = VERIFYING
            self.save()
            try:
                review, rcost, rending = await run_reviewer(plan, m, attempt, report, gates,
                                                            max(self.session_budget(ms), 1), run_dir, self.audit)
            except Exception as exc:
                log.exception("reviewer session error")
                review, rcost, rending = None, 0.0, f"session error: {exc}"
            self.state.add_cost(mid, rcost)
            (run_dir / f"attempt-{attempt}-review.json").write_text(json.dumps(review, indent=2))
            if review is None and is_usage_limit(rending):
                return await self.wait_for_usage_limit(m, rending)

            # 8. decide
            gates_ok = all(g["ok"] for g in gates)
            not_met = [i for i in (review or {}).get("done_when", []) if i.get("status") == "not_met"]
            passed = gates_ok and review is not None and review.get("verdict") == "pass" and not not_met
            human = list(dict.fromkeys((report.get("human_items") or []) + ((review or {}).get("human_checklist") or [])))
            if passed:
                ms.update(human_items=human, summary=review.get("summary", ""), feedback="")
                self.state.log_event(mid, f"attempt {attempt} passed verification")
                if mid in plan.raw.get("approval_before_merge", []):
                    ms["status"] = AWAITING_APPROVAL
                    self.save()
                    return await self.notifier.send(
                        f"🟡 Module {mid} passed and needs your approval to merge.\n{ms['summary']}\nReply /approve {mid}")
                return await self.merge_module(m)

            ms["feedback"] = self.feedback(gates, review, rending)
            self.state.log_event(mid, f"attempt {attempt} failed verification")
            self.save()
            failed_gates = ", ".join(g["cmd"] for g in gates if not g["ok"]) or "none"
            await self.notifier.send(f"↻ Module {mid} attempt {attempt} failed. Gates failing: {failed_gates}; "
                                     f"items not met: {len(not_met)}")

        ms["status"] = FAILED
        self.state.log_event(mid, "failed after max attempts")
        self.save()
        await self.notifier.send(f"❌ Module {mid} failed {plan.limits['max_attempts']} attempts. "
                                 f"See tools/foreman/runs/{mid}/. Fix, then /retry {mid}")

    @staticmethod
    def feedback(gates: list[dict], review: dict | None, review_ending: str) -> str:
        lines = []
        for g in gates:
            if not g["ok"]:
                lines.append(f"- Gate failed: `{g['cmd']}`\n```\n{g['tail'][-3000:]}\n```")
        if review is None:
            lines.append(f"- The Reviewer produced no verdict ({review_ending}).")
        else:
            for item in review.get("done_when", []):
                if item.get("status") == "not_met":
                    lines.append(f"- Not met: {item['item']} — {item.get('evidence', '')}")
            lines += [f"- Issue: {i}" for i in review.get("issues", [])]
        return "\n".join(lines)

    async def merge_module(self, m: dict) -> None:
        mid, plan = m["id"], self.plan
        ms = self.state.module(mid)
        try:
            sha = gitops.merge(plan.repo, plan.branch(m), plan.base,
                               f"Merge module {mid}: {Path(m['guide']).stem}", f"module-{mid}-done")
            if plan.raw.get("push_after_merge"):
                gitops.push(plan.repo, plan.base)
        except gitops.GitError as exc:
            return await self.block(m, [str(exc)])
        ms.update(status=DONE, merged=sha, approved=False)
        self.state.log_event(mid, f"merged into {plan.base} at {sha}")
        self.save()
        human = ms.get("human_items", [])
        await self.notifier.send(
            f"✅ Module {mid} done (merged {sha}, cost ${ms['cost']:.2f}, {ms['attempts']} attempt(s)).\n"
            + (ms.get("summary") or "")
            + (f"\nHuman items: {len(human)} (send /human)" if human else ""))

    # ---- summaries
    async def summary_loop(self) -> None:
        while True:
            now = datetime.now(IST)
            if now.hour >= self.plan.raw.get("daily_summary_hour_ist", 21) and self.state.data["last_summary_day"] != today_ist():
                self.state.data["last_summary_day"] = today_ist()
                self.save()
                await self.notifier.send("📋 Daily summary\n" + self.status_text() + "\n\n" + self.human_text())
            await asyncio.sleep(600)

    # ---- main loop
    async def run(self) -> None:
        self.state.data["stop"] = False
        self.save()
        await self.notifier.send("Foreman started.\n" + self.status_text())
        tasks = [asyncio.create_task(self.notifier.poll(self.on_remote_command)),
                 asyncio.create_task(self.summary_loop())]
        try:
            while True:
                await self.apply_commands()
                if self.state.data["stop"]:
                    break
                if self.state.data["paused"]:
                    await asyncio.sleep(30)
                    continue
                if self.state.data.get("limit_until", 0) > datetime.now(IST).timestamp():
                    await asyncio.sleep(60)
                    continue
                if self.state.cost_today() >= self.plan.limits["daily_budget_usd"]:
                    if self.state.data["budget_notified_day"] != today_ist():
                        self.state.data["budget_notified_day"] = today_ist()
                        self.save()
                        await self.notifier.send("💰 Daily budget reached. Resuming tomorrow (IST), or raise daily_budget_usd.")
                    await asyncio.sleep(300)
                    continue

                kind, item = self.next_step()
                if kind == "module":
                    await self.process_module(item)
                elif kind == "merge":
                    await self.merge_module(item)
                elif kind == "phase_gate":
                    if item["id"] not in self.state.data["phase_gate_notified"]:
                        self.state.data["phase_gate_notified"].append(item["id"])
                        self.save()
                        await self.notifier.send(f"🏁 Phase {item['id']} ({item['name']}) is complete.\n"
                                                 f"{self.status_text()}\n\nReview develop, then /approve {item['id']}")
                    await asyncio.sleep(60)
                elif kind == "wait":
                    await asyncio.sleep(60)
                else:
                    await self.notifier.send("🎉 All planned modules are done.")
                    break
        finally:
            for t in tasks:
                t.cancel()
            self.save()


# ---------------------------------------------------------------- CLI

def cmd_init(plan: Plan) -> None:
    repo = plan.repo
    if not gitops.is_repo(repo):
        gitops.git(repo, "init", "-b", "main")
        gitops.git(repo, "add", "-A")
        gitops.git(repo, "commit", "-m", "docs: planning documents and Foreman")
        print(f"Initialised git repo at {repo} with branch main.")
    if not gitops.branch_exists(repo, plan.base):
        gitops.git(repo, "branch", plan.base)
        print(f"Created branch {plan.base}.")
    print("Repo ready.")


def _describe(message: dict) -> list[str]:
    """Turn one transcript message into short readable lines."""
    kind = message.get("_type")
    lines = []
    content = message.get("content")
    for block in content if isinstance(content, list) else []:
        if not isinstance(block, dict):
            continue
        btype = block.get("_type")
        if kind == "AssistantMessage" and btype == "TextBlock" and block.get("text", "").strip():
            lines.append("💬 " + " ".join(block["text"].split())[:300])
        elif btype == "ToolUseBlock":
            data = block.get("input") or {}
            detail = data.get("description") or data.get("command") or data.get("file_path") or data.get("pattern") or ""
            lines.append(f"🔧 {block.get('name')}: {' '.join(str(detail).split())[:160]}")
        elif btype == "ToolResultBlock" and block.get("is_error"):
            lines.append("⚠️  " + " ".join(str(block.get("content")).split())[:200])
    if kind == "ResultMessage":
        cost = message.get("total_cost_usd") or 0
        lines.append(f"🏁 session ended: {message.get('subtype')} · {message.get('num_turns')} turns · est. ${cost:.2f}")
    return lines


def cmd_watch() -> int:
    """Follow the newest Builder/Reviewer session live, in readable form. Ctrl+C to exit."""
    import time
    current, position = None, 0
    print("Watching Foreman sessions (Ctrl+C to stop)...")
    try:
        while True:
            files = sorted(RUNS.glob("*/attempt-*-*.jsonl"), key=lambda p: p.stat().st_mtime)
            if files and files[-1] != current:
                current, position = files[-1], 0
                print(f"\n━━ module {current.parent.name} · {current.stem} ━━")
            if current:
                with open(current) as f:
                    f.seek(position)
                    for line in f:
                        try:
                            for out in _describe(json.loads(line)):
                                print(out, flush=True)
                        except json.JSONDecodeError:
                            pass
                    position = f.tell()
            time.sleep(2)
    except KeyboardInterrupt:
        return 0


def cmd_auth_check() -> int:
    """Show which Claude login the SDK's bundled Claude Code will use (no Claude usage)."""
    import subprocess
    import claude_agent_sdk
    cli = Path(claude_agent_sdk.__file__).parent / "_bundled" / "claude"
    if not cli.exists():
        cli = Path(shutil.which("claude") or "claude")
    proc = subprocess.run([str(cli), "auth", "status"], capture_output=True, text=True)
    try:
        info = json.loads(proc.stdout)
    except json.JSONDecodeError:
        print(proc.stdout or proc.stderr)
        return 1
    method = info.get("authMethod")
    print(f"logged in: {info.get('loggedIn')} · method: {method} · account: {info.get('email')}")
    if not info.get("loggedIn"):
        print("Not logged in: run the bundled CLI once and log in, or set CLAUDE_CODE_OAUTH_TOKEN.")
        return 1
    if method != "claude.ai":
        print("Warning: not a Claude subscription login; usage may be billed to an API account.")
    return 0


def cmd_dry_run(plan: Plan) -> int:
    problems = []
    for tool in ["git", "make", "uv", "docker", "node", "npm"]:
        print(f"  {'ok ' if shutil.which(tool) else 'MISSING'} {tool}")
        if not shutil.which(tool):
            problems.append(f"install {tool}")
    try:
        import claude_agent_sdk  # noqa: F401
        print("  ok  claude-agent-sdk")
    except ImportError:
        problems.append("run `uv sync` in tools/foreman")
    mode = plan.raw.get("auth", "subscription")
    print(f"  auth: {mode}")
    if mode == "subscription":
        if os.getenv("CLAUDE_CODE_OAUTH_TOKEN"):
            print("  ok  CLAUDE_CODE_OAUTH_TOKEN set (subscription token)")
        else:
            print("  note: using Claude Code's saved login (bundled CLI in claude-agent-sdk); "
                  "check it with `uv run foreman.py auth-check`")
    elif not os.getenv("ANTHROPIC_API_KEY"):
        problems.append("auth is api_key but ANTHROPIC_API_KEY is not set")
    if not (os.getenv("TELEGRAM_BOT_TOKEN") and os.getenv("TELEGRAM_CHAT_ID")):
        print("  note: Telegram not configured; notifications go to the log only")
    if not gitops.is_repo(plan.repo):
        problems.append("run `uv run foreman.py init`")
    else:
        if not gitops.branch_exists(plan.repo, plan.base):
            problems.append(f"create branch {plan.base} (uv run foreman.py init)")
        if not gitops.is_clean(plan.repo):
            problems.append("commit or stash uncommitted changes")

    foreman = Foreman(plan)
    kind, item = foreman.next_step()
    print(f"\nNext step: {kind} {item['id'] if isinstance(item, dict) else item or ''}")
    if kind == "module":
        blocked = pending_decisions(plan.repo, item.get("decisions", []))
        if blocked:
            problems += [f"decide '{d}' in docs/decisions.md" for d in blocked]
        missing = missing_accounts(plan.repo, item.get("accounts", []))
        if missing:
            print(f"  note: missing account keys (Builder will mock them): {', '.join(missing)}")
        from sessions import render
        print("\n--- Builder prompt preview ---\n")
        print(render("builder.md", module_id=item["id"], guide=item["guide"], phase_id=item["phase"]["id"],
                     phase_name=item["phase"]["name"], branch=plan.branch(item), attempt=1,
                     max_attempts=plan.limits["max_attempts"], notes_section="", accounts_section="",
                     feedback_section=""))
    print("\nProblems:" if problems else "\nReady to run.")
    for p in problems:
        print(f"  - {p}")
    return 1 if problems else 0


def main() -> int:
    load_dotenv(HERE / ".env")
    RUNS.mkdir(exist_ok=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s",
                        handlers=[logging.FileHandler(RUNS / "foreman.log"), logging.StreamHandler(sys.stdout)])
    # httpx logs full request URLs at INFO, and Telegram URLs contain the bot token
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    parser = argparse.ArgumentParser(description="Foreman: autonomous build agent for One Academy")
    parser.add_argument("command", choices=["run", "dry-run", "auth-check", "watch", "status", "human", "pause",
                                            "resume", "stop", "approve", "retry", "init"])
    parser.add_argument("arg", nargs="?")
    args = parser.parse_args()
    plan = Plan(HERE / "plan.yaml")
    apply_auth(plan)

    if args.command == "run":
        asyncio.run(Foreman(plan).run())
    elif args.command == "dry-run":
        return cmd_dry_run(plan)
    elif args.command == "auth-check":
        return cmd_auth_check()
    elif args.command == "watch":
        return cmd_watch()
    elif args.command == "init":
        cmd_init(plan)
    elif args.command == "status":
        print(Foreman(plan).status_text())
    elif args.command == "human":
        print(Foreman(plan).human_text())
    else:
        if args.command in ("approve", "retry") and not args.arg:
            parser.error(f"{args.command} needs a phase or module id")
        CommandQueue(HERE / "commands.jsonl").put(args.command, args.arg)
        print(f"Queued {args.command} {args.arg or ''}. Foreman applies it at the next checkpoint.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
