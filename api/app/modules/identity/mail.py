"""Account emails: verification, password reset, email change.

Module 10 (notifications) replaces `deliver()` with templated, queued delivery (SES in staging and
production). Until then: tests collect messages in `OUTBOX`, local development sends to Mailpit
over SMTP, and other environments only log (so no link is ever lost silently in a log-only setup).
"""

import smtplib
from dataclasses import dataclass
from email.message import EmailMessage

import structlog

from app.core.config import settings

log = structlog.get_logger()


@dataclass
class Mail:
    to: str
    subject: str
    body: str


OUTBOX: list[Mail] = []  # filled in tests only


def deliver(mail: Mail) -> None:
    """Send one message. Never raises: a mail failure must not fail the user's request."""
    try:
        if settings.ENV == "test":
            OUTBOX.append(mail)
        elif settings.ENV == "local":
            message = EmailMessage()
            message["From"] = settings.SES_FROM_EMAIL
            message["To"] = mail.to
            message["Subject"] = mail.subject
            message.set_content(mail.body)
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=5) as smtp:
                smtp.send_message(message)
        else:
            log.warning("mail_not_delivered_until_module_10", to=mail.to, subject=mail.subject)
    except Exception as exc:  # noqa: BLE001 - deliberately broad, see docstring
        log.warning("mail_delivery_failed", to=mail.to, subject=mail.subject, error=str(exc))


def _link(path: str, token: str) -> str:
    return f"{settings.APP_BASE_URL}{path}?token={token}"


def send_verification_email(to: str, name: str, token: str) -> None:
    deliver(
        Mail(
            to=to,
            subject="Verify your email for One Academy",
            body=(
                f"Hi {name},\n\nConfirm your email address to start buying courses:\n"
                f"{_link('/verify-email', token)}\n\nThis link works for 24 hours.\n"
            ),
        )
    )


def send_password_reset_email(to: str, name: str, token: str) -> None:
    deliver(
        Mail(
            to=to,
            subject="Reset your One Academy password",
            body=(
                f"Hi {name},\n\nChoose a new password:\n{_link('/reset-password', token)}\n\n"
                "This link works for 1 hour. If you didn't ask for it, ignore this email.\n"
            ),
        )
    )


def send_email_change_email(to: str, name: str, token: str) -> None:
    deliver(
        Mail(
            to=to,
            subject="Confirm your new email for One Academy",
            body=(
                f"Hi {name},\n\nConfirm this address as your new login email:\n"
                f"{_link('/verify-email', token)}\n\nThis link works for 24 hours.\n"
            ),
        )
    )
