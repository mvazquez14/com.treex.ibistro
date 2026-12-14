"""Proxy Nuna membership + payment recovery using the product SSO JWT."""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.nuna_auth import read_session_token

router = APIRouter(prefix="/billing", tags=["billing"])
_TIMEOUT = 20.0


def _nuna_api_base() -> str:
    if settings.NUNA_API_URL.strip():
        return settings.NUNA_API_URL.rstrip("/")
    parts = urlsplit(settings.NUNA_TOKEN_URL)
    return f"{parts.scheme}://{parts.netloc}/api/v1"


def _require_token(request: Request) -> str:
    token = read_session_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )
    return token


class ResolvePaymentSessionRequest(BaseModel):
    app_slug: str = Field(default="ibistro", min_length=1, max_length=40)
    return_url: str = Field(min_length=1, max_length=2048)


@router.get("/membership")
async def get_membership(
    request: Request,
    app_slug: str = Query(default="ibistro", max_length=40),
) -> dict[str, Any]:
    token = _require_token(request)
    if settings.MOCK_MODE:
        return {
            "subscription_status": "active",
            "grace_days_remaining": 0,
            "past_due_amount": "0.00",
            "currency": "MXN",
            "period_end": None,
            "plan_name": "iBistro",
            "plan_code": "ibistro",
            "app_slug": app_slug,
            "billing_action_url": settings.NUNA_BILLING_URL,
            "has_operational_access": True,
        }
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.get(
                f"{_nuna_api_base()}/billing/membership",
                params={"app_slug": app_slug},
                headers={"Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No se pudo consultar la membresía en Nuna",
        ) from exc
    if response.status_code >= 400:
        raise HTTPException(
            status_code=response.status_code,
            detail=response.json().get("detail")
            if response.headers.get("content-type", "").startswith("application/json")
            else "Error al consultar membresía",
        )
    body = response.json()
    if not isinstance(body, dict):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Respuesta de membresía inválida",
        )
    return body


@router.post("/resolve-payment-session")
async def resolve_payment_session(
    request: Request,
    body: ResolvePaymentSessionRequest,
) -> dict[str, str]:
    token = _require_token(request)
    if settings.MOCK_MODE:
        return {"url": body.return_url}
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.post(
                f"{_nuna_api_base()}/billing/resolve-payment-session",
                json={
                    "app_slug": body.app_slug,
                    "return_url": body.return_url,
                },
                headers={"Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="No se pudo abrir la sesión de pago",
        ) from exc
    if response.status_code >= 400:
        detail: Any = "Error al abrir sesión de pago"
        try:
            payload = response.json()
            if isinstance(payload, dict) and payload.get("detail"):
                detail = payload["detail"]
        except Exception:
            pass
        raise HTTPException(status_code=response.status_code, detail=detail)
    payload = response.json()
    url = payload.get("url") if isinstance(payload, dict) else None
    if not url:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Stripe no devolvió una URL de pago",
        )
    return {"url": str(url)}
