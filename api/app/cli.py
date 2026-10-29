"""Operational commands: `uv run python -m app.cli <command>`."""

import sys

import sentry_sdk

from app.core.sentry import init_sentry


def sentry_test() -> int:
    if not init_sentry("cli"):
        print("SENTRY_DSN is not set; nothing sent.")
        return 1
    try:
        raise RuntimeError("One Academy Sentry test error")
    except RuntimeError as exc:
        event_id = sentry_sdk.capture_exception(exc)
    sentry_sdk.flush(timeout=10)
    print(f"Sent test error to Sentry: {event_id}")
    return 0


COMMANDS = {"sentry-test": sentry_test}


def main(argv: list[str]) -> int:
    if len(argv) != 1 or argv[0] not in COMMANDS:
        print(f"usage: python -m app.cli {{{','.join(COMMANDS)}}}")
        return 2
    return COMMANDS[argv[0]]()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
