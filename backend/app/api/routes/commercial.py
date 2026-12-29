import uuid

from fastapi import APIRouter, Depends, Header, Request, Response

from app.api.deps import CurrentUser, SessionDep, SettingsDep, default_rate_limit, read_json_body
from app.schemas.commercial import CheckoutIn, OnboardingOut, PlanOut, RedirectOut
from app.services import billing_service, onboarding_service

router = APIRouter(tags=["plan"], dependencies=[Depends(default_rate_limit)])


@router.get("/orgs/{org_id}/plan")
async def plan(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> PlanOut:
    return PlanOut.model_validate(
        await billing_service.plan_view(session, settings, user.id, org_id)
    )


@router.post("/orgs/{org_id}/billing/checkout")
async def checkout(
    org_id: uuid.UUID,
    body: CheckoutIn,
    user: CurrentUser,
    session: SessionDep,
    settings: SettingsDep,
) -> RedirectOut:
    url = await billing_service.checkout(session, settings, user, org_id, body.plan)
    return RedirectOut(url=url)


@router.post("/orgs/{org_id}/billing/portal")
async def portal(
    org_id: uuid.UUID, user: CurrentUser, session: SessionDep, settings: SettingsDep
) -> RedirectOut:
    return RedirectOut(url=await billing_service.portal(session, settings, user.id, org_id))


@router.get("/orgs/{org_id}/onboarding")
async def onboarding(org_id: uuid.UUID, user: CurrentUser, session: SessionDep) -> OnboardingOut:
    return OnboardingOut.model_validate(await onboarding_service.state(session, user, org_id))


@router.post("/billing/webhook", status_code=204)
async def billing_webhook(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    signature: str = Header(default="", alias="Stripe-Signature"),
) -> Response:
    """Called by the payment provider; the signature is the authentication."""
    body = await read_json_body(request, session, settings)
    await billing_service.handle_event(session, settings, body, signature)
    return Response(status_code=204)
