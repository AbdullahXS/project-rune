"""The only way this server calls an address somebody else chose (SSRF protection).

HTTPS only. The name is resolved once, every address it gives must be public, and the
connection is made to that very address (TLS still verified against the name), so a second,
different DNS answer changes nothing. No redirects, no proxies, short timeout, capped response.
"""

import asyncio
import ipaddress
import socket
from collections.abc import AsyncIterator
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

PORTS = (443, 8443)
TIMEOUT_SECONDS = 10.0
MAX_RESPONSE = 64 * 1024
# IPv6 ranges that carry an IPv4 address inside them.
_NAT64 = (ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("64:ff9b:1::/48"))


class BlockedAddress(ValueError):
    pass


class EncodedReply(BlockedAddress):
    """Compression would let a small reply become a huge one."""


@dataclass(frozen=True)
class Reply:
    status: int
    body: bytes


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        # Never accept a form that hides an IPv4 address: mapped, compatible, 6to4, Teredo, NAT64.
        if ip.ipv4_mapped or ip.sixtofour or ip.teredo or any(ip in net for net in _NAT64):
            return False
        if ip in ipaddress.ip_network("::/96"):
            return False
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_unspecified)


def check_url(url: str) -> tuple[str, int, str]:
    """(host, port, path with query). Syntax only; addresses are checked when sending."""
    try:
        parts = urlsplit(url)
        port = parts.port or 443
    except ValueError as exc:
        raise BlockedAddress("not a valid address") from exc
    host = parts.hostname or ""
    if parts.scheme != "https" or not host:
        raise BlockedAddress("only https addresses are allowed")
    if parts.username or parts.password:
        raise BlockedAddress("addresses with credentials are not allowed")
    if port not in PORTS:
        raise BlockedAddress("only ports 443 and 8443 are allowed")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
            raise BlockedAddress("that host is not public") from None
    else:
        if not is_public(host):
            raise BlockedAddress("that address is not public")
    path = parts.path or "/"
    return host, port, f"{path}?{parts.query}" if parts.query else path


async def resolve(host: str, port: int) -> list[str]:
    loop = asyncio.get_running_loop()
    found = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [item[4][0] for item in found]


# Replaced by tests with a local fake.
transport: httpx.AsyncBaseTransport | None = None


async def request(
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    content: bytes | AsyncIterator[bytes] | None = None,
    seconds: float | None = None,
    max_response: int = MAX_RESPONSE,
) -> Reply:
    """`seconds` bounds the whole exchange, not just each read."""
    seconds = seconds or TIMEOUT_SECONDS
    async with asyncio.timeout(seconds):
        return await _exchange(method, url, headers, content, seconds, max_response)


async def _exchange(
    method: str,
    url: str,
    headers: dict[str, str] | None,
    content: bytes | AsyncIterator[bytes] | None,
    seconds: float,
    max_response: int,
) -> Reply:
    host, port, path = check_url(url)
    try:
        addresses = await resolve(host, port)
    except OSError as exc:
        raise BlockedAddress("the host name does not resolve") from exc
    if not addresses or not all(is_public(a) for a in addresses):
        raise BlockedAddress("the host resolves to an address that is not public")
    address = f"[{addresses[0]}]" if ":" in addresses[0] else addresses[0]
    name = f"[{host}]" if ":" in host else host
    sent = {
        **(headers or {}),
        "Host": name if port == 443 else f"{name}:{port}",
        "Accept-Encoding": "identity",
    }
    async with httpx.AsyncClient(
        transport=transport, trust_env=False, follow_redirects=False, timeout=seconds
    ) as client:
        outgoing = client.build_request(
            method,
            f"https://{address}:{port}{path}",
            headers=sent,
            content=content,
            extensions={"sni_hostname": host},
        )
        response = await client.send(outgoing, stream=True)
        try:
            if response.headers.get("content-encoding", "identity").lower() != "identity":
                raise EncodedReply("encoded replies are not accepted")
            body = bytearray()
            async for chunk in response.aiter_bytes():  # no decoding: see above
                body += chunk
                if len(body) >= max_response:
                    break
        finally:
            await response.aclose()
    return Reply(response.status_code, bytes(body[:max_response]))
