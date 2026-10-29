"""Builder and Reviewer sessions on the Claude Agent SDK (Claude Code as a library)."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    HookMatcher,
    ResultMessage,
    TextBlock,
    query,
)

from guard import make_guard

HERE = Path(__file__).resolve().parent

BUILDER_SCHEMA = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": ["complete", "partial", "blocked"]},
        "done_when": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"item": {"type": "string"}, "met": {"type": "boolean"}, "note": {"type": "string"}},
                "required": ["item", "met"],
            },
        },
        "tests_run": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"command": {"type": "string"}, "passed": {"type": "boolean"}},
                "required": ["command", "passed"],
            },
        },
        "human_items": {"type": "array", "items": {"type": "string"}},
        "blockers": {"type": "array", "items": {"type": "string"}},
        "proposed_decisions": {"type": "array", "items": {"type": "string"}},
        "notes": {"type": "string"},
    },
    "required": ["status", "done_when", "tests_run", "human_items", "blockers"],
}

REVIEWER_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["pass", "fail"]},
        "done_when": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "item": {"type": "string"},
                    "status": {"type": "string", "enum": ["met", "not_met", "needs_human"]},
                    "evidence": {"type": "string"},
                },
                "required": ["item", "status", "evidence"],
            },
        },
        "issues": {"type": "array", "items": {"type": "string"}},
        "human_checklist": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
    },
    "required": ["verdict", "done_when", "issues", "human_checklist", "summary"],
}

BUILDER_TOOLS = ["Read", "Write", "Edit", "MultiEdit", "Glob", "Grep", "Bash", "TodoWrite", "WebFetch", "WebSearch"]
REVIEWER_TOOLS = ["Read", "Glob", "Grep", "Bash", "TodoWrite"]


def render(template: str, **values) -> str:
    text = (HERE / "prompts" / template).read_text()
    for key, value in values.items():
        text = text.replace("{" + key + "}", str(value))
    return text


def _to_jsonable(obj):
    if hasattr(obj, "__dict__"):
        return {"_type": type(obj).__name__, **{k: v for k, v in vars(obj).items()}}
    return repr(obj)


def _extract_json(text: str | None) -> dict | None:
    """Fallback when structured_output is absent: take the last JSON object in the final text."""
    if not text:
        return None
    fenced = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    candidates = fenced or re.findall(r"(\{.*\})", text, re.S)
    for candidate in reversed(candidates):
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            continue
    return None


async def _run(prompt: str, options: ClaudeAgentOptions, transcript: Path, timeout_s: int):
    """Run one session, write every message to a JSONL transcript, return (structured, ResultMessage|None)."""
    transcript.parent.mkdir(parents=True, exist_ok=True)

    async def consume():
        result = None
        with open(transcript, "a") as out:
            async for message in query(prompt=prompt, options=options):
                out.write(json.dumps(message, default=_to_jsonable) + "\n")
                out.flush()
                if isinstance(message, ResultMessage):
                    result = message
        return result

    try:
        result = await asyncio.wait_for(consume(), timeout=timeout_s)
    except asyncio.TimeoutError:
        with open(transcript, "a") as out:
            out.write(json.dumps({"_type": "ForemanTimeout", "seconds": timeout_s}) + "\n")
        return None, None

    if result is None:
        return None, None
    structured = result.structured_output
    if isinstance(structured, str):
        structured = _extract_json(structured)
    if structured is None:
        structured = _extract_json(result.result)
    return structured, result


def _options(plan, role: str, schema: dict, append: str, max_turns: int, budget: float, audit) -> ClaudeAgentOptions:
    tools = BUILDER_TOOLS if role == "builder" else REVIEWER_TOOLS
    disallowed = ["Bash(git push *)", "Bash(terraform apply *)", "Bash(terraform destroy *)", "Bash(aws *)"]
    if role == "reviewer":
        disallowed += ["Write", "Edit", "MultiEdit", "NotebookEdit"]
    return ClaudeAgentOptions(
        cwd=str(plan.repo),
        model=plan.raw["model"],
        system_prompt={"type": "preset", "preset": "claude_code", "append": append},
        permission_mode=plan.raw.get("permission_mode", "dontAsk"),
        allowed_tools=tools,
        disallowed_tools=disallowed,
        hooks={"PreToolUse": [HookMatcher(hooks=[make_guard(plan.repo, role, audit)])]},
        setting_sources=["project"],
        max_turns=max_turns,
        max_budget_usd=max(budget, 0.5),
        output_format={"type": "json_schema", "schema": schema},
        env={"CLAUDE_AGENT_SDK_CLIENT_APP": "one-academy-foreman/0.1"},
    )


async def run_builder(plan, module: dict, attempt: int, feedback: str, missing_accounts: list[str],
                      budget: float, run_dir: Path, audit):
    phase = module["phase"]
    notes = module.get("notes", "").strip()
    prompt = render(
        "builder.md",
        module_id=module["id"],
        guide=module["guide"],
        phase_id=phase["id"],
        phase_name=phase["name"],
        branch=plan.branch(module),
        attempt=attempt,
        max_attempts=plan.limits["max_attempts"],
        notes_section=f"## Founder notes for this module\n\n{notes}\n\n" if notes else "",
        accounts_section=(
            "## Missing account keys\n\nThese are not configured, so use mocks and list live checks as human items: "
            + ", ".join(missing_accounts) + "\n\n" if missing_accounts else ""
        ),
        feedback_section=(
            "## Fix these from the previous attempt\n\nThe last attempt did not pass verification. "
            "Address every point before anything else:\n\n" + feedback + "\n\n" if feedback else ""
        ),
    )
    options = _options(
        plan, "builder", BUILDER_SCHEMA,
        "You are running unattended under Foreman. Never ask the user questions; report blockers in the final report.",
        plan.limits["builder_max_turns"], budget, audit,
    )
    report, result = await _run(prompt, options, run_dir / f"attempt-{attempt}-builder.jsonl",
                                plan.limits["session_timeout_min"] * 60)
    return report, _cost(result), _ending(result)


async def run_reviewer(plan, module: dict, attempt: int, builder_report: dict, gates: list[dict],
                       budget: float, run_dir: Path, audit):
    prompt = render(
        "reviewer.md",
        module_id=module["id"],
        guide=module["guide"],
        branch=plan.branch(module),
        integration_branch=plan.base,
        builder_report=json.dumps(builder_report, indent=2),
        gate_results=json.dumps(gates, indent=2),
    )
    options = _options(
        plan, "reviewer", REVIEWER_SCHEMA,
        "You are a read-only reviewer running unattended under Foreman. Never modify files.",
        plan.limits["reviewer_max_turns"], budget, audit,
    )
    verdict, result = await _run(prompt, options, run_dir / f"attempt-{attempt}-reviewer.jsonl",
                                 plan.limits["session_timeout_min"] * 60)
    return verdict, _cost(result), _ending(result)


def _cost(result) -> float:
    return float(getattr(result, "total_cost_usd", 0.0) or 0.0) if result else 0.0


def _ending(result) -> str:
    if result is None:
        return "no result (timeout or crash)"
    if result.is_error:
        status = f" http={result.api_error_status}" if result.api_error_status else ""
        return f"{result.subtype} ({result.stop_reason or 'error'}){status} {'; '.join(result.errors or [])}".strip()
    return result.subtype
