"""Public: no account, only an unguessable token (and a passcode when the link has one)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from app.api.deps import SessionDep, StorageDep, share_rate_limit
from app.api.files import file_response, stream_attachment
from app.schemas.review import (
    EarlierOut,
    Identity,
    ReceiptOut,
    SharedCommentIn,
    SharedCommentOut,
    SharedDecisionIn,
    SharedDecisionOut,
    SharedOut,
    SharedPages,
    TicketIn,
    TicketOut,
)
from app.services import play_service, review_changes, share_service

router = APIRouter(
    prefix="/share/{token}", tags=["share"], dependencies=[Depends(share_rate_limit)]
)
Passcode = Annotated[str | None, Header(alias="X-Share-Passcode", max_length=128)]


@router.get("")
async def describe(
    token: str, session: SessionDep, passcode: Passcode = None, latest: bool = False
) -> SharedOut:
    """`latest` shows the newest version of a delivery that was replaced."""
    return SharedOut.model_validate(await share_service.describe(session, token, passcode, latest))


@router.get("/pages")
async def pages(token: str, session: SessionDep, passcode: Passcode = None) -> SharedPages:
    """The pages under review as they are to be seen. The project itself is never sent."""
    found = await share_service.pages(session, token, passcode)
    return SharedPages.model_validate({"pages": found})


@router.get("/files/{name}", response_class=Response)
async def page_file(
    token: str,
    name: str,
    session: SessionDep,
    storage: StorageDep,
    passcode: Passcode = None,
) -> Response:
    """A picture or font of those pages, by the name they use."""
    data, mime = await share_service.page_file(session, storage, token, passcode, name)
    return file_response(data, mime, name)


@router.get("/earlier")
async def earlier(token: str, session: SessionDep, passcode: Passcode = None) -> EarlierOut:
    """The recipient's own comments of earlier rounds, and what changed since."""
    return EarlierOut.model_validate(await review_changes.for_client(session, token, passcode))


@router.get("/rounds/{review_id}/pages")
async def earlier_pages(
    token: str, review_id: uuid.UUID, session: SessionDep, passcode: Passcode = None
) -> SharedPages:
    """The pages of an earlier round the recipient was asked in."""
    found = await share_service.pages(session, token, passcode, review_id)
    return SharedPages.model_validate({"pages": found})


@router.get("/rounds/{review_id}/files/{name}", response_class=Response)
async def earlier_page_file(
    token: str,
    review_id: uuid.UUID,
    name: str,
    session: SessionDep,
    storage: StorageDep,
    passcode: Passcode = None,
) -> Response:
    data, mime = await share_service.page_file(session, storage, token, passcode, name, review_id)
    return file_response(data, mime, name)


@router.post("/films/{film_id}/ticket")
async def film_ticket(
    token: str, film_id: uuid.UUID, body: TicketIn, session: SessionDep, passcode: Passcode = None
) -> TicketOut:
    """For playing the film of this round, or of an earlier one the recipient was asked in."""
    ticket, seconds = await play_service.for_client(session, token, passcode, film_id, body.ticket)
    return TicketOut(ticket=ticket, seconds=seconds)


@router.get("/comments")
async def comments(
    token: str, session: SessionDep, passcode: Passcode = None
) -> list[SharedCommentOut]:
    rows = await share_service.comments(session, token, passcode)
    return [SharedCommentOut.model_validate(r) for r in rows]


@router.post("/comments", status_code=201)
async def add_comment(
    token: str, body: SharedCommentIn, session: SessionDep, passcode: Passcode = None
) -> SharedCommentOut:
    return SharedCommentOut.model_validate(
        await share_service.add_comment(session, token, passcode, body.model_dump())
    )


@router.post("/decision")
async def decide(
    token: str, body: SharedDecisionIn, session: SessionDep, passcode: Passcode = None
) -> SharedDecisionOut:
    decision, status = await share_service.decide(
        session, token, passcode, body.decision, body.note, body.name, body.email
    )
    return SharedDecisionOut(decision=decision, review_status=status)


@router.get("/items/{item_id}/download", response_class=Response)
async def download_item(
    token: str,
    item_id: uuid.UUID,
    session: SessionDep,
    storage: StorageDep,
    passcode: Passcode = None,
    latest: bool = False,
) -> Response:
    blob, filename = await share_service.download_item(session, token, passcode, item_id, latest)
    return stream_attachment(storage.stream(blob.storage_key), blob.mime, filename, blob.bytes)


@router.get("/items/{item_id}/preview", response_class=Response)
async def item_preview(
    token: str,
    item_id: uuid.UUID,
    session: SessionDep,
    storage: StorageDep,
    passcode: Passcode = None,
    latest: bool = False,
) -> Response:
    data = await share_service.item_preview(session, storage, token, passcode, item_id, latest)
    return file_response(data, "image/webp", "preview.webp")


@router.get("/archive", response_class=Response)
async def download_archive(
    token: str,
    session: SessionDep,
    storage: StorageDep,
    passcode: Passcode = None,
    latest: bool = False,
) -> Response:
    key, filename = await share_service.download_archive(session, token, passcode, latest)
    return stream_attachment(storage.stream(key), "application/zip", filename)


@router.post("/receipt")
async def receipt(
    token: str,
    body: Identity,
    session: SessionDep,
    passcode: Passcode = None,
    latest: bool = False,
) -> ReceiptOut:
    """The recipient confirms they have the files."""
    event = await share_service.receipt(session, token, passcode, body.name, body.email, latest)
    return ReceiptOut(received_at=event.created_at)
