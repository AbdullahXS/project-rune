"""The way to picture and material sources a browser may not read by itself.

Closed on purpose: signed-in people only, a fixed list of sources and hosts, GET only, capped.
Redirects are followed only to hosts of the same source, and the checks of `core/outbound.py`
hold for each of them. What somebody searches for can give away unreleased work, so addresses
arrive in the body of a request and are written to no log.
"""

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urljoin, urlsplit

import httpx

from app.core import outbound

Kind = Literal["json", "file"]
# The name the sources see. Nothing about the person or this server.
AGENT = "Rune (design application)"
MAX_BYTES: dict[str, int] = {"json": 8 * 1024 * 1024, "file": 80 * 1024 * 1024}
SECONDS: dict[str, float] = {"json": 20.0, "file": 180.0}
MAX_REDIRECTS = 3


@dataclass(frozen=True)
class Source:
    id: str
    hosts: frozenset[str]


SOURCES = {
    s.id: s
    for s in (
        Source("nasa", frozenset({"images-api.nasa.gov", "images-assets.nasa.gov"})),
        Source(
            "cleveland",
            frozenset({"openaccess-api.clevelandart.org", "openaccess-cdn.clevelandart.org"}),
        ),
        Source(
            "ambientcg",
            frozenset(
                {
                    "ambientcg.com",
                    "acg-media.struffelproductions.com",
                    "acg-download.struffelproductions.com",
                }
            ),
        ),
        Source(
            "polyhaven", frozenset({"api.polyhaven.com", "cdn.polyhaven.com", "dl.polyhaven.org"})
        ),
    )
}


class RelayRefused(Exception):
    """`code` says why, in words the client can show. Never the address."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def offered(chosen: str) -> list[str]:
    """What the operator leaves on: a comma-separated list, or "all"."""
    if chosen.strip() == "all":
        return list(SOURCES)
    wanted = {c.strip() for c in chosen.split(",")}
    return [s for s in SOURCES if s in wanted]


def _check(source: Source, url: str) -> tuple[str, str]:
    host, port, path = outbound.check_url(url)
    if port != 443 or host not in source.hosts:
        raise RelayRefused(422, "not_on_list", "That address is not on the list of this source")
    return host, path


async def _ask(client: httpx.AsyncClient, source: Source, url: str) -> httpx.Response:
    for _ in range(MAX_REDIRECTS + 1):
        host, path = _check(source, url)
        try:
            addresses = await outbound.resolve(host, 443)
        except OSError as exc:
            raise outbound.BlockedAddress("the host name does not resolve") from exc
        if not addresses or not all(outbound.is_public(a) for a in addresses):
            raise outbound.BlockedAddress("the host resolves to an address that is not public")
        address = f"[{addresses[0]}]" if ":" in addresses[0] else addresses[0]
        request = client.build_request(
            "GET",
            f"https://{address}{path}",
            headers={"Host": host, "Accept-Encoding": "identity", "User-Agent": AGENT},
            extensions={"sni_hostname": host},
        )
        response = await client.send(request, stream=True)
        if response.status_code not in (301, 302, 303, 307, 308):
            return response
        target = response.headers.get("location", "")
        await response.aclose()
        url = urljoin(url, target)
        if not urlsplit(url).hostname:
            break
    raise RelayRefused(502, "source_failed", "The source sent an answer that leads nowhere")


def _refuse_status(status: int) -> None:
    if status in (429, 503):
        raise RelayRefused(503, "source_busy", "The source is busy; try again later")
    if status == 404:
        raise RelayRefused(404, "source_missing", "The source no longer has this")
    if status != 200:
        raise RelayRefused(502, "source_failed", f"The source answered with error {status}")


@dataclass
class Answer:
    size: int | None
    chunks: AsyncIterator[bytes]


async def open_file(source_id: str, url: str, kind: Kind) -> Answer:
    """The start of the answer has been checked; the rest is read while it is passed on.

    Past the cap the connection is broken off, so a cut file can never pass for a whole one."""
    source = SOURCES[source_id]
    limit, seconds = MAX_BYTES[kind], SECONDS[kind]
    client = httpx.AsyncClient(
        transport=outbound.transport, trust_env=False, follow_redirects=False, timeout=20.0
    )
    response: httpx.Response | None = None
    try:
        async with asyncio.timeout(20.0):
            response = await _ask(client, source, url)
        _refuse_status(response.status_code)
        if response.headers.get("content-encoding", "identity").lower() != "identity":
            raise RelayRefused(502, "source_failed", "The source sent an answer in an odd form")
        declared = response.headers.get("content-length", "")
        size = int(declared) if declared.isdigit() else None
        if size is not None and size > limit:
            raise RelayRefused(413, "source_too_large", "The file is too large")
    except BaseException as exc:
        if response is not None:
            await response.aclose()
        await client.aclose()
        if isinstance(exc, outbound.BlockedAddress):
            raise RelayRefused(422, "not_on_list", "That address cannot be used") from None
        if isinstance(exc, TimeoutError | httpx.HTTPError):
            raise RelayRefused(502, "source_failed", "The source could not be reached") from None
        raise

    async def chunks() -> AsyncIterator[bytes]:
        total = 0
        try:
            async with asyncio.timeout(seconds):
                async for chunk in response.aiter_bytes():
                    total += len(chunk)
                    if total > limit:
                        raise RelayRefused(413, "source_too_large", "The file is too large")
                    yield chunk
        finally:
            await response.aclose()
            await client.aclose()

    return Answer(size, chunks())


async def read_json(source_id: str, url: str) -> bytes:
    """A search answer, handed on only if it is what it says."""
    answer = await open_file(source_id, url, "json")
    try:
        body = b"".join([chunk async for chunk in answer.chunks])
        json.loads(body)
    except (TimeoutError, httpx.HTTPError):
        raise RelayRefused(502, "source_failed", "The source could not be reached") from None
    except (ValueError, RecursionError):
        raise RelayRefused(502, "source_failed", "The source sent something unreadable") from None
    return body
