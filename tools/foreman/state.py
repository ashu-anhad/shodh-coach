"""Persistent Foreman state (state.json) and the command queue (commands.jsonl)."""

from __future__ import annotations

import fcntl
import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

IST = timezone(timedelta(hours=5, minutes=30))

# Module statuses (docs/agent/foreman-sop.md, section 4)
PENDING = "pending"
IN_PROGRESS = "in_progress"
VERIFYING = "verifying"
BLOCKED = "blocked"
FAILED = "failed"
AWAITING_APPROVAL = "awaiting_approval"
DONE = "done"


def today_ist() -> str:
    return datetime.now(IST).date().isoformat()


class State:
    def __init__(self, path: Path):
        self.path = path
        self.data: dict = {
            "modules": {},
            "approved_phases": [],
            "phase_gate_notified": [],
            "paused": False,
            "stop": False,
            "cost": {"total": 0.0, "by_day": {}},
            "last_summary_day": None,
            "budget_notified_day": None,
        }
        if path.exists():
            self.data.update(json.loads(path.read_text()))

    def module(self, module_id: str) -> dict:
        return self.data["modules"].setdefault(
            module_id,
            {
                "status": PENDING,
                "attempts": 0,
                "cost": 0.0,
                "cost_since_retry": 0.0,
                "human_items": [],
                "blockers": [],
                "feedback": "",
                "history": [],
            },
        )

    def add_cost(self, module_id: str, usd: float) -> None:
        usd = float(usd or 0.0)
        ms = self.module(module_id)
        ms["cost"] = round(ms["cost"] + usd, 4)
        ms["cost_since_retry"] = round(ms["cost_since_retry"] + usd, 4)
        cost = self.data["cost"]
        cost["total"] = round(cost["total"] + usd, 4)
        day = today_ist()
        cost["by_day"][day] = round(cost["by_day"].get(day, 0.0) + usd, 4)

    def cost_today(self) -> float:
        return self.data["cost"]["by_day"].get(today_ist(), 0.0)

    def log_event(self, module_id: str, event: str) -> None:
        stamp = datetime.now(IST).strftime("%Y-%m-%d %H:%M IST")
        self.module(module_id)["history"].append(f"{stamp} {event}")

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".state-")
        with os.fdopen(fd, "w") as f:
            json.dump(self.data, f, indent=2)
        os.replace(tmp, self.path)


class CommandQueue:
    """Append-only file so the CLI (another process) and Telegram can send commands."""

    def __init__(self, path: Path):
        self.path = path

    def put(self, command: str, arg: str | None = None, source: str = "cli") -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        line = json.dumps({"command": command, "arg": arg, "source": source,
                           "at": datetime.now(IST).isoformat()})
        with open(self.path, "a") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            f.write(line + "\n")
            fcntl.flock(f, fcntl.LOCK_UN)

    def drain(self) -> list[dict]:
        if not self.path.exists():
            return []
        with open(self.path, "r+") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            lines = [json.loads(line) for line in f.read().splitlines() if line.strip()]
            f.seek(0)
            f.truncate()
            fcntl.flock(f, fcntl.LOCK_UN)
        return lines
