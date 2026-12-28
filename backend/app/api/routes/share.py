"""Public: no account, only an unguessable token (and a passcode when the link has one)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response

from app.api.deps import SessionDep, StorageDep, share_rate_limit
from app.api.files import file_response, stream_attachment
from app.schemas.review import (
    Identity,
    ReceiptOut,
    SharedCommentIn,
    SharedCommentOut,
    SharedDecisionIn,
    SharedDecisionOut,
    SharedDocument,
    SharedOut,
)
from app.services import share_service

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


@router.get("/document")
async def document(token: str, session: SessionDep, passcode: Passcode = None) -> SharedDocument:
    return SharedDocument(document=await share_service.document(session, token, passcode))


@router.get("/assets/{sha256}", response_class=Response)
async def asset(
    token: str,
    sha256: str,
    session: SessionDep,
    storage: StorageDep,
    passcode: Passcode = None,
) -> Response:
    data, mime = await share_service.asset(session, storage, token, passcode, sha256)
    return file_response(data, mime, sha256[:16])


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
    data, mime, filename = await share_service.download_item(
        session, storage, token, passcode, item_id, latest
    )
    return file_response(data, mime, filename, attachment=True)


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
