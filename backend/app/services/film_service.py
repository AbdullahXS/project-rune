"""Films under review: the rendered file of one round, never the project as it is now.

A film is uploaded first (`/uploads`) and added here; opening the review or a new round takes it
in. So nobody is asked to watch something that is not there yet.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.models import Blob, Review, ReviewFilm
from app.repositories import base as repo
from app.repositories import review as review_repo
from app.services import access, asset_service, media, rounds
from app.services.access import OrgContext
from app.storage import Storage

UNUSED = timedelta(days=2)
MAX_FILMS = 20


async def add(
    session: AsyncSession,
    storage: Storage,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    file: media.ProcessedFile,
    data: dict[str, Any],
) -> ReviewFilm:
    ctx = await access.authorize_org(session, user_id, org_id)
    access.require_staff(ctx)
    project, project_ctx = await access.authorize_project(
        session, user_id, data["project_id"], "edit"
    )
    if project_ctx is None or project.org_id != org_id:
        raise access.not_found("Project not found")
    if data["composition_id"] not in (project.document.get("compositions") or {}):
        raise access.not_found("Film not found in this project")
    if not file.mime.startswith("video/"):
        raise AppError(415, "not_a_film", "This file is not a film")
    if data["subtitles"] and not data["subtitles"].startswith("WEBVTT"):
        raise AppError(422, "bad_subtitles", "Subtitles have to be WebVTT")
    blob = await asset_service.store_blob(session, storage, file, org_id=org_id, user_id=None)
    return await repo.add(
        session, ReviewFilm(org_id=org_id, blob_id=blob.id, added_by=user_id, **data)
    )


async def take_in(
    session: AsyncSession, ctx: OrgContext, review: Review, film_ids: list[uuid.UUID]
) -> None:
    """Only films the same person added for this project, and each only once."""
    wanted = list(dict.fromkeys(film_ids))
    compositions = set()
    for film_id in wanted:
        film = await repo.get_in_org(session, ReviewFilm, ctx.org_id, film_id)
        if (
            film is None
            or film.review_id is not None
            or film.added_by != ctx.user_id
            or film.project_id != review.project_id
        ):
            raise access.not_found("Film not found")
        if film.composition_id in compositions:
            raise AppError(422, "film_twice", "The same film was given twice")
        compositions.add(film.composition_id)
        film.review_id = review.id
    await session.flush()


def _view(film: ReviewFilm, blob: Blob, round_: int) -> dict[str, Any]:
    fields = {c.name: getattr(film, c.name) for c in ReviewFilm.__table__.columns}
    return {**fields, "bytes": blob.bytes, "mime": blob.mime, "round": round_}


async def of_review(
    session: AsyncSession, review: Review, *, seen_by: str | None = None
) -> list[dict[str, Any]]:
    """This round's films, then those of earlier rounds. `seen_by`: somebody from outside gets
    earlier rounds only if they were asked in them."""
    out = [_view(f, b, review.round) for f, b in await review_repo.films(session, review.id)]
    if not out:
        return []
    for earlier in await rounds.earlier(session, review, seen_by=seen_by):
        out += [_view(f, b, earlier.round) for f, b in await review_repo.films(session, earlier.id)]
    return out


async def file_of(
    session: AsyncSession, review: Review, film_id: uuid.UUID, *, seen_by: str | None = None
) -> tuple[Blob, str]:
    for film in await of_review(session, review, seen_by=seen_by):
        if film["id"] == film_id:
            blob = await review_repo.blob_by_id(session, review.org_id, film["blob_id"])
            if blob is not None:
                return blob, film["name"]
    raise access.not_found("Film not found")


async def check_time(session: AsyncSession, review: Review, data: dict[str, Any]) -> None:
    """A comment at a time has to be on a film of this round, and inside it."""
    if data.get("composition_id") is None:
        return
    for film, _ in await review_repo.films(session, review.id):
        if film.composition_id == data["composition_id"]:
            if max(data["start_ms"] or 0, data["end_ms"] or 0) > film.duration_ms:
                raise AppError(422, "outside_film", "That time is after the end of the film")
            return
    raise access.not_found("Film not found")


async def purge(session: AsyncSession, now: datetime | None = None) -> None:
    await review_repo.drop_unused_films(session, (now or datetime.now(UTC)) - UNUSED)
