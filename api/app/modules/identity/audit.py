"""Audit log writer (FR-ADM-29, SEC-12). Call from every admin and security-relevant mutation."""

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.core.ratelimit import client_ip
from app.modules.identity.models import AuditLog


def record(
    db: Session,
    actor_id: uuid.UUID | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | str,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    request: Any = None,
) -> AuditLog:
    """Add an audit row to the current transaction (the caller commits with its own change)."""
    entry = AuditLog(
        actor_user_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        before=before,
        after=after,
        ip=client_ip(request) if request is not None else None,
    )
    db.add(entry)
    return entry
