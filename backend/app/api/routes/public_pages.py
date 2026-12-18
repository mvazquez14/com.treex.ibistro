"""HTML micro-landing at /c/{slug}."""

from datetime import date
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from starlette.datastructures import FormData
from starlette.responses import Response

from app.api.deps import SessionDep
from app.api.forms import float_field, int_field, optional_uuid
from app.schemas.catalog import QuoteExtraIn
from app.schemas.quotes import MonthAvailability, PublicQuoteIn
from app.services import quoting
from app.templating import failure, templates

router = APIRouter(tags=["public"])


def _event_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="La fecha no es válida",
        )


def _text(form: FormData, name: str) -> str:
    value = form.get(name)
    return value.strip() if isinstance(value, str) else ""


def _optional_float(value: str) -> float | None:
    cleaned = (value or "").strip()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _texts(form: FormData, name: str) -> list[str]:
    return [item.strip() for item in form.getlist(name) if isinstance(item, str)]


async def _quote_form(request: Request) -> PublicQuoteIn:
    form = await request.form()
    package_id = optional_uuid(_text(form, "package_id"))
    booking = _text(form, "booking")
    slot_raw, _sep, start_raw = booking.partition("|")
    slot_id = optional_uuid(slot_raw) or optional_uuid(_text(form, "slot_id"))
    start_time = start_raw or _text(form, "start_time") or None
    if package_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Elige un paquete",
        )
    if slot_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Elige un horario",
        )
    selected: dict[UUID, list[UUID]] = {}
    for raw in _texts(form, "choice"):
        group_raw, sep, rest = raw.partition(":")
        if not sep:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="La variante no es válida",
            )
        recipe_raw, qty_sep, qty_raw = rest.partition(":")
        group_id = optional_uuid(group_raw)
        recipe_id = optional_uuid(recipe_raw)
        if group_id is None or recipe_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="La variante no es válida",
            )
        if qty_sep:
            try:
                quantity = int(qty_raw)
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="La variante no es válida",
                )
        else:
            quantity = 1
        if quantity < 1:
            continue
        selected.setdefault(group_id, []).extend([recipe_id] * quantity)
    extras: list[QuoteExtraIn] = []
    for raw in _texts(form, "extra"):
        extra_id = optional_uuid(raw)
        if extra_id is None:
            continue
        quantity_text = _text(form, f"extra_qty_{extra_id}") or "1"
        extras.append(
            QuoteExtraIn(
                extra_id=extra_id,
                quantity=float_field(quantity_text, "La cantidad"),
            )
        )
    return PublicQuoteIn(
        package_id=package_id,
        event_date=_event_date(_text(form, "event_date")),
        slot_id=slot_id,
        guest_count=int_field(_text(form, "guest_count"), "Los invitados"),
        package_quantity=float_field(_text(form, "package_quantity") or "1", "La cantidad del paquete"),
        full_name=_text(form, "full_name"),
        phone=_text(form, "phone"),
        whatsapp_phone=_text(form, "whatsapp_phone"),
        email=_text(form, "email") or None,
        venue_address=_text(form, "venue_address"),
        address_line1=_text(form, "address_line1") or None,
        address_line2=_text(form, "address_line2") or None,
        neighborhood=_text(form, "neighborhood") or None,
        city=_text(form, "city") or None,
        state=_text(form, "state") or None,
        postal_code=_text(form, "postal_code") or None,
        country=_text(form, "country") or "México",
        address_notes=_text(form, "address_notes") or None,
        latitude=_optional_float(_text(form, "latitude")),
        longitude=_optional_float(_text(form, "longitude")),
        place_id=_text(form, "place_id") or None,
        special_requests=_text(form, "special_requests") or None,
        selected_options=selected,
        extras=extras,
        delivery_zone_id=optional_uuid(_text(form, "delivery_zone_id")),
        start_time=start_time,
        setup_time=_text(form, "setup_time") or None,
    )


def _error(request: Request, exc: HTTPException) -> Response:
    message, code = failure(exc)
    return templates.TemplateResponse(
        request,
        "public/error.html",
        {"message": message},
        status_code=code,
    )


@router.get("/c/{slug}/availability", response_model=MonthAvailability)
async def availability(
    session: SessionDep,
    slug: str,
    month: str = Query(min_length=7, max_length=7),
) -> MonthAvailability:
    return await quoting.public_month(session, slug, month)


@router.get("/c/{slug}/manifest.webmanifest")
async def landing_manifest(session: SessionDep, slug: str) -> JSONResponse:
    page = await quoting.landing_page(session, slug)
    name = (page.business_name or "iBistro").strip() or "iBistro"
    icon_src = (page.logo_url or "").strip() or "/static/pwa/icon-512.png"
    body = {
        "name": name,
        "short_name": name[:12],
        "start_url": f"/c/{page.slug}",
        "scope": f"/c/{page.slug}",
        "display": "standalone",
        "background_color": "#060604",
        "theme_color": "#060604",
        "lang": "es-MX",
        "icons": [
            {
                "src": icon_src,
                "sizes": "192x192",
                "type": "image/png",
                "purpose": "any",
            },
            {
                "src": icon_src if page.logo_url else "/static/pwa/icon-512.png",
                "sizes": "512x512",
                "type": "image/png",
                "purpose": "any",
            },
        ],
    }
    return JSONResponse(
        content=body,
        media_type="application/manifest+json",
        headers={"Cache-Control": "public, max-age=300"},
    )


@router.get("/c/{slug}")
async def landing(request: Request, session: SessionDep, slug: str) -> Response:
    try:
        page = await quoting.landing_page(session, slug)
    except HTTPException as exc:
        return _error(request, exc)
    return templates.TemplateResponse(request, "public/landing.html", {"page": page})


@router.post("/c/{slug}/preview")
async def preview(request: Request, session: SessionDep, slug: str) -> Response:
    try:
        data = await _quote_form(request)
        priced = await quoting.preview_public_quote(session, slug, data)
    except HTTPException as exc:
        message, code = failure(exc)
        return templates.TemplateResponse(
            request,
            "public/preview.html",
            {"preview": None, "error": message},
            status_code=code,
        )
    return templates.TemplateResponse(
        request,
        "public/preview.html",
        {"preview": priced, "error": None},
    )


@router.post("/c/{slug}/quotes")
async def send_quote(
    request: Request, session: SessionDep, slug: str, tasks: BackgroundTasks
) -> Response:
    try:
        data = await _quote_form(request)
        created = await quoting.submit_public_quote(session, slug, data, tasks)
        await session.commit()
    except HTTPException as exc:
        await session.rollback()
        return _error(request, exc)
    return templates.TemplateResponse(
        request,
        "public/result.html",
        {"page": created, "business_name": data.full_name},
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/c/{slug}/order/{public_token}")
async def order_tracking(
    request: Request, session: SessionDep, slug: str, public_token: UUID
) -> Response:
    from app.services import restaurant_orders
    from app.services.restaurant_orders import status_label

    try:
        page = await quoting.landing_page(session, slug)
        order = await restaurant_orders.get_public_order(session, public_token)
    except HTTPException as exc:
        return _error(request, exc)
    if str(order.tracking_url).find(f"/c/{slug}/") < 0 and page.slug != slug:
        return _error(
            request,
            HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No se encontró el pedido"),
        )
    status_value = (
        order.status.value if hasattr(order.status, "value") else str(order.status)
    )
    payment_value = (
        order.payment_method.value
        if hasattr(order.payment_method, "value")
        else str(order.payment_method)
    )
    fulfillment_value = (
        order.fulfillment_type.value
        if hasattr(order.fulfillment_type, "value")
        else str(order.fulfillment_type)
    )
    return templates.TemplateResponse(
        request,
        "public/order_tracking.html",
        {
            "page": page,
            "order": order,
            "public_token": str(order.public_token),
            "status_value": status_value,
            "payment_method_value": payment_value,
            "fulfillment_value": fulfillment_value,
            "status_label": status_label(order.status),
            "status_steps": [
                ("new", "Recibido"),
                ("preparing", "En preparación"),
                ("ready", "Listo"),
                ("out_for_delivery", "En camino"),
                ("delivered", "Entregado"),
            ],
        },
    )
