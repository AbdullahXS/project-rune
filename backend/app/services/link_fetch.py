"""Fetches a picture or a published spreadsheet from an address a signed-in person typed.

This is not a proxy: GET only, public addresses only (the checks of ``core/outbound.py``), every
redirect checked again, a size cap, and only a picture or plain text is handed back, judged by
its bytes. Nothing about the address is logged.
"""

import asyncio
from typing import Literal
from urllib.parse import urljoin

import httpx

from app.core import outbound

Kind = Literal["picture", "sheet"]
MAX_BYTES: dict[str, int] = {"picture": 30 * 1024 * 1024, "sheet": 5 * 1024 * 1024}
MAX_REDIRECTS = 3
SECONDS = 30.0


class LinkRefused(Exception):
    """`code` says why, in words the client can show."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def sniff(kind: Kind, body: bytes) -> str | None:
    """The true type, or None when it is not what was asked for."""
    if kind == "picture":
        if body.startswith(b"\x89PNG\r\n\x1a\n"):
            return "image/png"
        if body.startswith(b"\xff\xd8\xff"):
            return "image/jpeg"
        if body.startswith((b"GIF87a", b"GIF89a")):
            return "image/gif"
        if body[:4] == b"RIFF" and body[8:12] == b"WEBP":
            return "image/webp"
        return None
    head = body[:4096]
    wide = head.startswith(b"\xff\xfe")
    # A page of markup is what a wrong or private link answers with.
    markup = head.lstrip(b"\xef\xbb\xbf \t\r\n").startswith(b"<")
    if not body or markup or (b"\x00" in head and not wide):
        return None
    return "text/csv"


async def fetch(url: str, kind: Kind) -> tuple[bytes, str]:
    try:
        async with asyncio.timeout(SECONDS):
            body = await _follow(url, MAX_BYTES[kind])
    except outbound.BlockedAddress as exc:
        raise LinkRefused("link_blocked", f"That address cannot be used: {exc}") from None
    except TimeoutError:
        raise LinkRefused("link_failed", "The address took too long to answer") from None
    except httpx.HTTPError:
        raise LinkRefused("link_failed", "The address could not be reached") from None
    mime = sniff(kind, body)
    if mime is None:
        wanted = "a PNG, JPEG, GIF or WebP picture" if kind == "picture" else "a CSV file"
        raise LinkRefused("link_type", f"That address does not give {wanted}")
    return body, mime


async def _follow(url: str, max_bytes: int) -> bytes:
    for _ in range(MAX_REDIRECTS + 1):
        host, port, path = outbound.check_url(url)
        try:
            addresses = await outbound.resolve(host, port)
        except OSError as exc:
            raise outbound.BlockedAddress("the host name does not resolve") from exc
        if not addresses or not all(outbound.is_public(a) for a in addresses):
            raise outbound.BlockedAddress("the host resolves to an address that is not public")
        address = f"[{addresses[0]}]" if ":" in addresses[0] else addresses[0]
        name = f"[{host}]" if ":" in host else host
        async with httpx.AsyncClient(
            transport=outbound.transport, trust_env=False, follow_redirects=False, timeout=SECONDS
        ) as client:
            request = client.build_request(
                "GET",
                f"https://{address}:{port}{path}",
                headers={
                    "Host": name if port == 443 else f"{name}:{port}",
                    "Accept-Encoding": "identity",
                    "User-Agent": "Rune",
                },
                extensions={"sni_hostname": host},
            )
            response = await client.send(request, stream=True)
            try:
                if response.status_code in (301, 302, 303, 307, 308):
                    target = response.headers.get("location")
                    if not target:
                        raise LinkRefused("link_failed", "The address leads nowhere")
                    url = urljoin(url, target)
                    continue
                if response.status_code != 200:
                    raise LinkRefused(
                        "link_failed", f"The address answered with error {response.status_code}"
                    )
                if response.headers.get("content-encoding", "identity").lower() != "identity":
                    raise outbound.EncodedReply("encoded replies are not accepted")
                declared = response.headers.get("content-length", "")
                if declared.isdigit() and int(declared) > max_bytes:
                    raise LinkRefused("link_too_large", "The file is too large")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body += chunk
                    if len(body) > max_bytes:
                        raise LinkRefused("link_too_large", "The file is too large")
                return bytes(body)
            finally:
                await response.aclose()
    raise LinkRefused("link_failed", "The address redirects too often")
