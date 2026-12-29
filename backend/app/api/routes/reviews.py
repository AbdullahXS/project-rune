import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, StorageDep, default_rate_limit
from app.schemas.review import (
    CommentEdit,
    CommentIn,
    CommentOut,
    DecisionIn,
    EarlierOut,
    FilmAdded,
    FilmCreate,
    ResolveIn,
    ReviewCreate,
    ReviewCreated,
    ReviewDetail,
    ReviewOut,
    ReviewPage,
    ReviewStatus,
    RoundCreate,
    SharedDocument,
    TicketIn,
    TicketOut,
    ViewAdded,
    ViewCreate,
)
from app.services import (
    client_view,
    film_service,
    play_service,
    review_changes,
    review_service,
    upload_service,
)

router = APIRouter(
    prefix="/orgs/{org_id}/reviews", tags=["reviews"], dependencies=[Depends(default_rate_limit)]
)


def _created(review: Any, links: list[dict[str, Any]]) -> ReviewCreated:
    return ReviewCreated(**ReviewOut.model_validate(review).model_dump(), links=links)


@router.post("", status_code=201)
async def create_review(
    org_id: uuid.UUID,
    body: ReviewCreate,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ReviewCreated:
    review, links = await review_service.create_review(
        session, settings, user.id, org_id, body.model_dump()
    )
    return _created(review, links)


@router.get("")
async def list_reviews(
    org_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
    project_id: uuid.UUID | None = None,
    job_id: uuid.UUID | None = None,
    status: ReviewStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    cursor: str | None = None,
) -> ReviewPage:
    rows, next_cursor = await review_service.list_reviews(
        session, user.id, org_id, project_id, job_id, status, limit, cursor
    )
    return ReviewPage(items=[ReviewOut.model_validate(r) for r in rows], next_cursor=next_cursor)


@router.post("/films", status_code=201)
async def add_film(
    org_id: uuid.UUID,
    body: FilmCreate,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
) -> FilmAdded:
    """A rendered film for a review that is about to be opened (`film_ids`). Unused after two
    days, it is removed."""
    async with upload_service.whole(
        session, storage, settings, user.id, org_id, body.upload_id
    ) as found:
        film = await film_service.add(
            session, storage, user.id, org_id, found.file, body.model_dump(exclude={"upload_id"})
        )
        out = FilmAdded(id=film.id)
    return out


@router.post("/views", status_code=201)
async def add_view(
    org_id: uuid.UUID,
    body: ViewCreate,
    user: CurrentUser,
    session: SessionDep,
    storage: StorageDep,
    settings: SettingsDep,
) -> ViewAdded:
    """The pages a link shows, drawn by the Studio: a ZIP file with `view.json` and the files its
    pages name. Unused after two days, it is removed."""
    async with upload_service.whole(
        session, storage, settings, user.id, org_id, body.upload_id, archive=True
    ) as found:
        view = await client_view.add(
            session,
            storage,
            user.id,
            org_id,
            found.file.path,
            project_id=body.project_id,
            revision=body.revision,
            review_id=body.review_id,
        )
        out = ViewAdded(id=view.id)
    return out


@router.get("/waiting")
async def waiting_reviews(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[ReviewOut]:
    """Reviews whose links show nothing until their view is added: at most 50."""
    rows = await client_view.waiting(session, user.id, org_id)
    return [ReviewOut.model_validate(r) for r in rows]


@router.post("/{review_id}/films/{film_id}/ticket")
async def film_ticket(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    film_id: uuid.UUID,
    body: TicketIn,
    user: CurrentUser,
    session: SessionDep,
) -> TicketOut:
    """For playing a film of this round or of an earlier one, for 15 minutes; ask again in time."""
    ticket, seconds = await play_service.for_member(
        session, user.id, org_id, review_id, film_id, body.ticket
    )
    return TicketOut(ticket=ticket, seconds=seconds)


@router.get("/{review_id}")
async def get_review(
    org_id: uuid.UUID, review_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ReviewDetail:
    return ReviewDetail.model_validate(
        await review_service.get_review(session, user.id, org_id, review_id),
        from_attributes=True,
    )


@router.get("/{review_id}/document")
async def get_review_document(
    org_id: uuid.UUID, review_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> SharedDocument:
    """The frozen document under review."""
    return SharedDocument(
        document=await review_service.get_snapshot_document(session, user.id, org_id, review_id)
    )


@router.post("/{review_id}/rounds", status_code=201)
async def new_round(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    body: RoundCreate,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> ReviewCreated:
    review, links = await review_service.new_round(
        session,
        settings,
        user.id,
        org_id,
        review_id,
        body.due_date,
        body.link_expires_in_days,
        body.film_ids,
        body.view_id,
    )
    return _created(review, links)


@router.post("/{review_id}/cancel")
async def cancel_review(
    org_id: uuid.UUID, review_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> ReviewOut:
    return ReviewOut.model_validate(
        await review_service.cancel_review(session, user.id, org_id, review_id)
    )


@router.post("/{review_id}/decision")
async def decide(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    body: DecisionIn,
    user: CurrentUser,
    session: SessionDep,
) -> ReviewDetail:
    return ReviewDetail.model_validate(
        await review_service.decide(session, user.id, org_id, review_id, body.decision, body.note),
        from_attributes=True,
    )


@router.get("/{review_id}/earlier-comments")
async def earlier_comments(
    org_id: uuid.UUID, review_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> EarlierOut:
    """Comments of earlier rounds, what changed about their parts since, and what else did."""
    return EarlierOut.model_validate(
        await review_changes.for_team(session, user.id, org_id, review_id)
    )


@router.get("/{review_id}/comments")
async def list_comments(
    org_id: uuid.UUID, review_id: uuid.UUID, user: CurrentUser, session: SessionDep
) -> list[CommentOut]:
    rows = await review_service.list_comments(session, user.id, org_id, review_id)
    return [CommentOut.model_validate(r) for r in rows]


@router.post("/{review_id}/comments", status_code=201)
async def add_comment(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    body: CommentIn,
    user: CurrentUser,
    session: SessionDep,
) -> CommentOut:
    return CommentOut.model_validate(
        await review_service.add_comment(session, user, org_id, review_id, body.model_dump())
    )


@router.patch("/{review_id}/comments/{comment_id}")
async def edit_comment(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: CommentEdit,
    user: CurrentUser,
    session: SessionDep,
) -> CommentOut:
    return CommentOut.model_validate(
        await review_service.edit_comment(
            session, user.id, org_id, review_id, comment_id, body.body
        )
    )


@router.delete("/{review_id}/comments/{comment_id}", status_code=204)
async def delete_comment(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
    user: CurrentUser,
    session: SessionDep,
) -> Response:
    await review_service.delete_comment(session, user.id, org_id, review_id, comment_id)
    return Response(status_code=204)


@router.post("/{review_id}/comments/{comment_id}/resolve")
async def resolve_comment(
    org_id: uuid.UUID,
    review_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: ResolveIn,
    user: CurrentUser,
    session: SessionDep,
) -> CommentOut:
    return CommentOut.model_validate(
        await review_service.resolve_comment(
            session, user.id, org_id, review_id, comment_id, body.resolved
        )
    )
