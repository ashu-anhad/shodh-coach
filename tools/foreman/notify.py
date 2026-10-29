"""Notifications and remote commands over Telegram (falls back to the log when not configured)."""

from __future__ import annotations

import asyncio
import logging

import httpx

log = logging.getLogger("foreman")

COMMANDS = {"status", "pause", "resume", "stop", "approve", "retry", "human", "help"}


class Notifier:
    def __init__(self, token: str | None, chat_id: str | None):
        self.token = token
        self.chat_id = str(chat_id) if chat_id else None
        self.enabled = bool(token and chat_id)
        self._offset = 0

    @property
    def _base(self) -> str:
        return f"https://api.telegram.org/bot{self.token}"

    async def send(self, text: str) -> None:
        log.info("NOTIFY %s", text.replace("\n", " | "))
        if not self.enabled:
            return
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                await client.post(f"{self._base}/sendMessage",
                                  json={"chat_id": self.chat_id, "text": text[:4000]})
        except httpx.HTTPError as exc:
            log.warning("Telegram send failed: %s", exc)

    async def poll(self, on_command) -> None:
        """Long-poll Telegram for commands from the configured chat only. `on_command(cmd, arg)` is async."""
        if not self.enabled:
            return
        async with httpx.AsyncClient(timeout=40) as client:
            while True:
                try:
                    resp = await client.get(f"{self._base}/getUpdates",
                                            params={"offset": self._offset, "timeout": 30})
                    for update in resp.json().get("result", []):
                        self._offset = update["update_id"] + 1
                        message = update.get("message") or {}
                        if str(message.get("chat", {}).get("id")) != self.chat_id:
                            continue  # ignore anyone else
                        text = (message.get("text") or "").strip()
                        if not text.startswith("/"):
                            continue  # plain chat messages are not commands
                        parts = text.lstrip("/").split()
                        if not parts:
                            continue
                        cmd = parts[0].split("@")[0].lower()
                        arg = parts[1] if len(parts) > 1 else None
                        if cmd in COMMANDS:
                            await on_command(cmd, arg)
                        else:
                            await self.send("Unknown command. Send /help.")
                except (httpx.HTTPError, ValueError) as exc:
                    log.warning("Telegram poll failed: %s", exc)
                    await asyncio.sleep(15)
