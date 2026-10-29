"""Git operations and automated quality gates. Only Foreman merges and tags."""

from __future__ import annotations

import subprocess
from pathlib import Path


class GitError(RuntimeError):
    pass


def git(repo: Path, *args: str, check: bool = True) -> str:
    proc = subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True)
    if check and proc.returncode != 0:
        raise GitError(f"git {' '.join(args)} failed: {proc.stderr.strip() or proc.stdout.strip()}")
    return proc.stdout.strip()


def is_repo(repo: Path) -> bool:
    return (repo / ".git").exists()


def branch_exists(repo: Path, branch: str) -> bool:
    return bool(git(repo, "branch", "--list", branch))


def current_branch(repo: Path) -> str:
    return git(repo, "rev-parse", "--abbrev-ref", "HEAD")


def is_clean(repo: Path) -> bool:
    return git(repo, "status", "--porcelain") == ""


def checkout_module_branch(repo: Path, branch: str, base: str) -> None:
    """Switch to the module branch, creating it from the integration branch if needed."""
    if branch_exists(repo, branch):
        git(repo, "checkout", branch)
    else:
        git(repo, "checkout", base)
        git(repo, "checkout", "-b", branch)


def commit_all(repo: Path, message: str) -> bool:
    if is_clean(repo):
        return False
    git(repo, "add", "-A")
    git(repo, "commit", "-m", message)
    return True


def has_commits_beyond(repo: Path, base: str) -> bool:
    return int(git(repo, "rev-list", "--count", f"{base}..HEAD") or "0") > 0


def merge(repo: Path, branch: str, base: str, message: str, tag: str) -> str:
    """Merge the module branch into the integration branch with a merge commit and tag it."""
    git(repo, "checkout", base)
    proc = subprocess.run(["git", "merge", "--no-ff", "-m", message, branch],
                          cwd=repo, capture_output=True, text=True)
    if proc.returncode != 0:
        git(repo, "merge", "--abort", check=False)
        raise GitError(f"merge of {branch} into {base} failed: {proc.stdout.strip()} {proc.stderr.strip()}")
    git(repo, "tag", "-f", tag)
    return git(repo, "rev-parse", "--short", "HEAD")


def push(repo: Path, base: str) -> None:
    git(repo, "push", "origin", base, "--tags")


def run_gates(repo: Path, commands: list[str], timeout_s: int) -> list[dict]:
    """Run each gate command; keep pass/fail and the tail of its output."""
    results = []
    for cmd in commands:
        try:
            proc = subprocess.run(cmd, shell=True, cwd=repo, capture_output=True,
                                  text=True, timeout=timeout_s)
            ok = proc.returncode == 0
            output = (proc.stdout + "\n" + proc.stderr).strip()
        except subprocess.TimeoutExpired:
            ok, output = False, f"timed out after {timeout_s}s"
        results.append({"cmd": cmd, "ok": ok, "tail": "\n".join(output.splitlines()[-40:])})
    return results
