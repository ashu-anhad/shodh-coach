"""PreToolUse guard: enforces the SOP authority matrix on every Builder and Reviewer tool call."""

from __future__ import annotations

import re
from pathlib import Path

# (pattern, reason) - checked against every Bash command, both roles
COMMON_DENY = [
    (r"\bgit\s+push\b", "pushing is reserved for Foreman and the founder"),
    (r"\bgit\s+(merge|rebase|cherry-pick|filter-branch|filter-repo|tag)\b", "history changes are reserved for Foreman"),
    (r"\bgit\s+reset\s+--hard\b", "hard resets are not allowed"),
    (r"\bgit\s+switch\b", "stay on the module branch"),
    (r"\bgit\s+checkout\s+(?!--)\S", "stay on the module branch (use `git checkout -- <path>` to restore files)"),
    (r"\bgit\s+branch\s+-[dDmM]\b", "branch deletion and renames are reserved for Foreman"),
    (r"\bgit\s+config\s+--global\b", "global git config is off limits"),
    (r"\bterraform\s+(apply|destroy|import|plan|state|taint)\b", "Terraform beyond fmt/validate is a founder task"),
    (r"(^|[\s;&|(])aws\s", "the AWS CLI is a founder task"),
    (r"(^|[\s;&|(])(gh|ssh|scp|sftp)\s", "remote access is not allowed"),
    (r"\bsudo\b", "sudo is not allowed"),
    (r"\b(curl|wget)\b[^|;]*\|\s*(sudo\s+)?(ba|z)?sh\b", "piping downloads into a shell is not allowed"),
    (r"\brm\s+-[a-zA-Z]*[rR][a-zA-Z]*\s+(/|~|\$HOME|\.\.)", "recursive delete outside the repo"),
    (r"\b(npm|pnpm|yarn|uv|twine)\s+publish\b", "publishing packages is not allowed"),
    (r"\bdocker\s+(system|volume|image)\s+prune\b", "pruning Docker data is not allowed"),
    (r"\b(shutdown|reboot|launchctl|systemctl|crontab)\b", "system administration is not allowed"),
    (r"rzp_live_", "live Razorpay keys must never be used"),
]

# Extra rules for the read-only Reviewer
REVIEWER_DENY = [
    (r"\bgit\s+(add|commit|stash|restore|rm|mv|clean|apply|am|revert)\b", "the Reviewer is read-only"),
    (r"(^|[;&|]\s*)(rm|mv|cp|touch|mkdir|tee|chmod)\b", "the Reviewer is read-only"),
    (r"\bsed\s+-i\b", "the Reviewer is read-only"),
    (r">\s*(?!&|/dev/null)\S", "the Reviewer must not write files"),
]

# Paths (relative to the repo) no session may write
PROTECTED = ("docs/brd.txt", "docs/decisions.md", "docs/agent/", "tools/foreman/", ".git/")
WRITE_TOOLS = {"Write", "Edit", "MultiEdit", "NotebookEdit"}


def _writes_protected(command: str) -> bool:
    """True only when a shell write op targets a protected path (reads like `cat docs/decisions.md` are fine)."""
    for p in PROTECTED:
        target = re.escape(p)
        patterns = [
            rf">{{1,2}}\s*['\"]?(\./)?{target}",                       # > file, >> file
            rf"\btee\s+(-a\s+)?['\"]?(\./)?{target}",                  # tee file
            rf"\bsed\s+-i\S*\s+(.*\s)?['\"]?(\./)?{target}",           # sed -i ... file
            rf"\b(rm|truncate|chmod|chown)\s+(-\S+\s+)*['\"]?(\./)?{target}",
            rf"\b(mv|cp)\s+(-\S+\s+)*\S+\s+['\"]?(\./)?{target}",      # mv/cp INTO a protected path
            rf"\bmv\s+(-\S+\s+)*['\"]?(\./)?{target}",                 # moving a protected file away
        ]
        if any(re.search(pat, command) for pat in patterns):
            return True
    return False


def _deny(input_data: dict, reason: str) -> dict:
    return {
        "hookSpecificOutput": {
            "hookEventName": input_data.get("hook_event_name", "PreToolUse"),
            "permissionDecision": "deny",
            "permissionDecisionReason": f"Blocked by Foreman SOP: {reason}",
        }
    }


def _is_secret(path: Path) -> bool:
    name = path.name.lower()
    if name == ".env" or (name.startswith(".env.") and not name.endswith(".example")):
        return True
    return name.endswith((".pem", ".key", ".p12")) or name.startswith("id_rsa") or name.startswith("id_ed25519")


def make_guard(repo: Path, role: str, audit):
    """Return an async PreToolUse hook for role 'builder' or 'reviewer'. `audit(str)` logs denials."""
    repo = repo.resolve()
    bash_rules = COMMON_DENY + (REVIEWER_DENY if role == "reviewer" else [])

    async def guard(input_data, tool_use_id, context):
        tool = input_data.get("tool_name", "")
        tool_input = input_data.get("tool_input") or {}

        if tool == "Bash":
            command = tool_input.get("command", "")
            for pattern, reason in bash_rules:
                if re.search(pattern, command):
                    audit(f"{role} denied Bash ({reason}): {command[:200]}")
                    return _deny(input_data, reason)
            if _writes_protected(command):
                audit(f"{role} denied Bash touching protected path: {command[:200]}")
                return _deny(input_data, "protected files are edited by the founder only")

        if tool in WRITE_TOOLS:
            if role == "reviewer":
                return _deny(input_data, "the Reviewer is read-only")
            raw = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
            path = Path(raw)
            path = (path if path.is_absolute() else repo / path).resolve()
            if not path.is_relative_to(repo):
                audit(f"builder denied write outside repo: {path}")
                return _deny(input_data, "writes outside the repository are not allowed")
            rel = path.relative_to(repo).as_posix()
            if any(rel == p or rel.startswith(p) for p in PROTECTED):
                audit(f"builder denied write to protected path: {rel}")
                return _deny(input_data, f"{rel} is edited by the founder only")
            if _is_secret(path):
                audit(f"builder denied write to secret file: {rel}")
                return _deny(input_data, "secret files are managed by the founder")

        return {}

    return guard
