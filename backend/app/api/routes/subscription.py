from fastapi import APIRouter, Request

from app.api.deps import CurrentTenant
from app.core.config import settings
from app.core.nuna_auth import organization_from_claims, read_session_claims

router = APIRouter(prefix="/subscription", tags=["subscription"])


@router.get("/status")
async def subscription_status(
    request: Request, tenant: CurrentTenant
) -> dict[str, str | bool | int | None]:
    claims = read_session_claims(request) or {}
    org = organization_from_claims(claims) if claims else {}
    has_operational = bool(
        org.get("has_operational_access", tenant.has_active_plan)
    )
    status_value = str(
        org.get("subscription_status")
        or ("active" if has_operational else "suspended")
    )
    message = (
        None
        if has_operational
        else "Suscripción suspendida — actualiza tu pago en Nuna"
    )
    return {
        "has_active_plan": has_operational,
        "has_operational_access": has_operational,
        "subscription_status": status_value,
        "grace_days_remaining": int(org.get("grace_days_remaining") or 0),
        "past_due_amount": str(org.get("past_due_amount") or "0.00"),
        "currency": str(org.get("currency") or "MXN"),
        "billing_url": settings.NUNA_BILLING_URL,
        "billing_action_url": org.get("billing_action_url"),
        "message": message,
    }
