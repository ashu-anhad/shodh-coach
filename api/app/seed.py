"""Idempotent seed data: `make seed`.

Modules add their seeders here: roles and permissions (02), PhD stages (03),
business settings (07) and the first super admin (02).
"""

import structlog

from app.core.logging import configure_logging

log = structlog.get_logger()

SEEDERS: list = []


def main() -> None:
    configure_logging()
    for seeder in SEEDERS:
        seeder()
    log.info("seed_complete", seeders=len(SEEDERS))


if __name__ == "__main__":
    main()
