"""Public restaurant orders and kitchen desk status transitions."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, status
from sqlmodel import col, func, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.models import (
    DeliveryZone,
    Lead,
    MenuItem,
    MenuItemModifierLink,
    MenuModifierGroup,
    MenuModifierOption,
    RestaurantOrder,
    Tenant,
    Warehouse,
)
from app.models.enums import (
    FulfillmentType,
    LeadSource,
    PaymentMethod,
    PaymentStatus,
    RestaurantOrderStatus,
)
from app.schemas.restaurant import (
    DeskOrderIn,
    PublicOrderIn,
    PublicOrderOut,
    RestaurantOrderCounts,
    RestaurantOrderRead,
)
from app.services.catalog_common import clean_name, clean_text, owned
from app.services.menu_catalog import explosion_for_recipe
from app.services.inventory_service import sell_physical
from app.services.provider_types import has_restaurant
from app.services.quoting import (
    quote_totals,
    require_phone,
    tenant_by_slug,
)
from app.services.reservations import tenant_tax_rate

_ACTIVE = {
    RestaurantOrderStatus.NEW,
    RestaurantOrderStatus.ACCEPTED,
    RestaurantOrderStatus.PREPARING,
    RestaurantOrderStatus.READY,
    RestaurantOrderStatus.OUT_FOR_DELIVERY,
}

_STATUS_NOTIFY = {
    RestaurantOrderStatus.PREPARING,
    RestaurantOrderStatus.READY,
    RestaurantOrderStatus.OUT_FOR_DELIVERY,
}


async def create_public_order(
    session: AsyncSession,
    slug: str,
    data: PublicOrderIn,
    tasks: BackgroundTasks | None = None,
) -> PublicOrderOut:
    tenant = await tenant_by_slug(session, slug)
    order = await _create_order(
        session,
        tenant,
        customer_name=data.customer_name,
        customer_phone=data.customer_phone,
        fulfillment=data.fulfillment_type,
        delivery_zone_id=data.delivery_zone_id,
        delivery_address=data.delivery_address,
        address_line1=data.address_line1,
        address_line2=data.address_line2,
        neighborhood=data.neighborhood,
        city=data.city,
        state=data.state,
        postal_code=data.postal_code,
        country=data.country,
        address_notes=data.address_notes,
        latitude=data.latitude,
        longitude=data.longitude,
        place_id=data.place_id,
        delivery_references=data.delivery_references,
        payment_method=data.payment_method,
        customer_notes=data.customer_notes,
        scheduled_for=data.scheduled_for,
        items=data.items,
        initial_status=RestaurantOrderStatus.NEW,
        mark_paid=False,
        tasks=tasks,
    )
    return PublicOrderOut(
        id=order.id,
        order_number=order.order_number,
        public_token=order.public_token,
        status=order.status,
        tracking_url=_tracking_url(tenant.slug, order.public_token),
        total_amount=order.total_amount,
        payment_method=order.payment_method,
        payment_status=order.payment_status,
    )


async def create_desk_order(
    session: AsyncSession,
    tenant: Tenant,
    data: DeskOrderIn,
    tasks: BackgroundTasks | None = None,
) -> RestaurantOrderRead:
    initial = (
        RestaurantOrderStatus.PREPARING
        if data.send_to_kitchen
        else RestaurantOrderStatus.NEW
    )
    order = await _create_order(
        session,
        tenant,
        customer_name=data.customer_name,
        customer_phone=data.customer_phone,
        fulfillment=data.fulfillment_type,
        delivery_zone_id=data.delivery_zone_id,
        delivery_address=data.delivery_address,
        address_line1=data.address_line1,
        address_line2=data.address_line2,
        neighborhood=data.neighborhood,
        city=data.city,
        state=data.state,
        postal_code=data.postal_code,
        country=data.country,
        address_notes=data.address_notes,
        latitude=data.latitude,
        longitude=data.longitude,
        place_id=data.place_id,
        delivery_references=data.delivery_references,
        payment_method=data.payment_method,
        customer_notes=data.customer_notes,
        scheduled_for=data.scheduled_for,
        items=data.items,
        initial_status=initial,
        mark_paid=data.mark_paid,
        tasks=tasks,
    )
    if initial is RestaurantOrderStatus.PREPARING and not order.inventory_settled:
        await _settle_inventory(session, tenant, order)
    return _order_read(order, tenant.slug)


async def _create_order(
    session: AsyncSession,
    tenant: Tenant,
    *,
    customer_name: str,
    customer_phone: str,
    fulfillment: FulfillmentType,
    delivery_zone_id: UUID | None,
    delivery_address: str,
    address_line1: str | None = None,
    address_line2: str | None = None,
    neighborhood: str | None = None,
    city: str | None = None,
    state: str | None = None,
    postal_code: str | None = None,
    country: str | None = "México",
    address_notes: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    place_id: str | None = None,
    delivery_references: str,
    payment_method: PaymentMethod,
    customer_notes: str | None,
    scheduled_for: datetime | None,
    items: list[Any],
    initial_status: RestaurantOrderStatus,
    mark_paid: bool,
    tasks: BackgroundTasks | None,
) -> RestaurantOrder:
    if not tenant.has_active_plan:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este negocio no está disponible temporalmente",
        )
    if not has_restaurant(tenant.provider_types):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Este negocio no acepta pedidos de restaurante",
        )
    if not items:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Agrega al menos un platillo",
        )
    phone = require_phone(customer_phone)
    name = clean_name(customer_name)
    from app.services.address_format import (
        apply_structured_fields,
        from_mapping,
        resolve_flat_address,
    )

    fee = Decimal("0.00")
    zone_id = None
    address = ""
    references = ""
    structured = from_mapping(
        {
            "formatted_address": delivery_address,
            "address_line1": address_line1,
            "address_line2": address_line2,
            "neighborhood": neighborhood,
            "city": city,
            "state": state,
            "postal_code": postal_code,
            "country": country,
            "address_notes": address_notes or delivery_references,
            "latitude": latitude,
            "longitude": longitude,
            "place_id": place_id,
        }
    )
    if fulfillment is FulfillmentType.DELIVERY:
        if delivery_zone_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Selecciona la zona de entrega",
            )
        zone = await owned(
            session,
            DeliveryZone,
            delivery_zone_id,
            tenant.id,
            "No se encontró la zona de entrega",
        )
        zone_id = zone.id
        fee = zone.freight_cost
        address = resolve_flat_address(
            structured=structured,
            explicit_flat=clean_name(delivery_address, limit=500),
        )
        references = clean_text(structured.address_notes or delivery_references)
        structured.address_notes = references
    if payment_method is PaymentMethod.CASH and not tenant.accepts_cash:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Este negocio no acepta efectivo",
        )
    if payment_method is PaymentMethod.TRANSFER and not tenant.accepts_transfer:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Este negocio no acepta transferencia",
        )

    priced_items, subtotal = await _price_items(session, tenant.id, items)
    rate = tenant_tax_rate(tenant)
    _, tax, total = quote_totals(subtotal + fee, Decimal("0.00"), rate, rate > 0)
    lead = await _upsert_lead(session, tenant.id, name, phone)
    order_number = await _next_order_number(session, tenant.id)
    order = RestaurantOrder(
        tenant_id=tenant.id,
        order_number=order_number,
        lead_id=lead.id,
        customer_name=name,
        customer_phone=phone,
        fulfillment_type=fulfillment,
        delivery_zone_id=zone_id,
        delivery_address=address,
        delivery_references=references,
        items_json=priced_items,
        subtotal=subtotal,
        delivery_fee=fee,
        tax_amount=tax,
        total_amount=total,
        payment_method=payment_method,
        payment_status=PaymentStatus.PAID if mark_paid else PaymentStatus.UNPAID,
        status=initial_status,
        customer_notes=clean_text(customer_notes) or None,
        scheduled_for=scheduled_for,
    )
    if fulfillment is FulfillmentType.DELIVERY:
        apply_structured_fields(order, structured)
        order.delivery_address = address
        order.delivery_references = references
        order.address_notes = references
    session.add(order)
    await session.flush()
    from app.services.whatsapp_flows import notify_restaurant_order_created

    await notify_restaurant_order_created(tasks, session, tenant, order)
    if initial_status is RestaurantOrderStatus.PREPARING:
        from app.services.whatsapp_flows import notify_restaurant_order_status

        await notify_restaurant_order_status(tasks, session, tenant, order)
    return order


async def get_public_order(
    session: AsyncSession, public_token: UUID
) -> RestaurantOrderRead:
    order = await _by_token(session, public_token)
    tenant = await session.get(Tenant, order.tenant_id)
    slug = tenant.slug if tenant else ""
    return _order_read(order, slug)


async def upload_receipt(
    session: AsyncSession,
    public_token: UUID,
    receipt_url: str,
    tasks: BackgroundTasks | None = None,
) -> RestaurantOrderRead:
    order = await _by_token(session, public_token)
    if order.payment_method is not PaymentMethod.TRANSFER:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Solo los pedidos con transferencia pueden subir comprobante",
        )
    order.receipt_file_url = receipt_url
    session.add(order)
    await session.flush()
    tenant = await session.get(Tenant, order.tenant_id)
    if tenant is not None:
        from app.services.whatsapp_flows import notify_restaurant_payment_received

        await notify_restaurant_payment_received(tasks, session, tenant, order)
    return _order_read(order, tenant.slug if tenant else "")


async def list_orders(
    session: AsyncSession,
    tenant: Tenant,
    *,
    status_filter: RestaurantOrderStatus | None = None,
    scheduled_only: bool = False,
) -> list[RestaurantOrderRead]:
    statement = select(RestaurantOrder).where(RestaurantOrder.tenant_id == tenant.id)
    if status_filter is not None:
        statement = statement.where(RestaurantOrder.status == status_filter)
    if scheduled_only:
        statement = statement.where(col(RestaurantOrder.scheduled_for).is_not(None))
    result = await session.exec(statement)
    rows = list(result.all())
    if scheduled_only:
        rows.sort(key=lambda row: row.scheduled_for or row.created_at)
    else:
        rows.sort(key=lambda row: row.created_at, reverse=True)
    return [_order_read(row, tenant.slug) for row in rows]


async def order_counts(session: AsyncSession, tenant: Tenant) -> RestaurantOrderCounts:
    result = await session.exec(
        select(RestaurantOrder.status, func.count())
        .where(RestaurantOrder.tenant_id == tenant.id)
        .group_by(RestaurantOrder.status)
    )
    counts = {status.value: 0 for status in RestaurantOrderStatus}
    for status_value, total in result.all():
        key = status_value.value if hasattr(status_value, "value") else str(status_value)
        counts[key] = int(total)
    active = sum(counts[status.value] for status in _ACTIVE)
    return RestaurantOrderCounts(
        new=counts["new"],
        accepted=counts["accepted"],
        preparing=counts["preparing"],
        ready=counts["ready"],
        out_for_delivery=counts["out_for_delivery"],
        delivered=counts["delivered"],
        cancelled=counts["cancelled"],
        active=active,
    )


async def update_status(
    session: AsyncSession,
    tenant: Tenant,
    order_id: UUID,
    new_status: RestaurantOrderStatus,
    tasks: BackgroundTasks | None = None,
) -> RestaurantOrderRead:
    order = await owned(
        session, RestaurantOrder, order_id, tenant.id, "No se encontró el pedido"
    )
    if order.status is RestaurantOrderStatus.CANCELLED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El pedido ya está cancelado",
        )
    if order.status is RestaurantOrderStatus.DELIVERED and new_status is not RestaurantOrderStatus.DELIVERED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El pedido ya fue entregado",
        )
    previous = order.status
    order.status = new_status
    session.add(order)
    await session.flush()
    settle_statuses = {
        RestaurantOrderStatus.ACCEPTED,
        RestaurantOrderStatus.PREPARING,
    }
    if (
        new_status in settle_statuses
        and not order.inventory_settled
        and previous not in settle_statuses
    ):
        await _settle_inventory(session, tenant, order)
    if new_status in _STATUS_NOTIFY and new_status is not previous:
        from app.services.whatsapp_flows import notify_restaurant_order_status

        await notify_restaurant_order_status(tasks, session, tenant, order)
    return _order_read(order, tenant.slug)


async def _price_items(
    session: AsyncSession, tenant_id: UUID, lines: list[Any]
) -> tuple[list[dict[str, Any]], Decimal]:
    snapshot: list[dict[str, Any]] = []
    subtotal = Decimal("0.00")
    for line in lines:
        item = await owned(
            session, MenuItem, line.menu_item_id, tenant_id, "No se encontró el platillo"
        )
        if not item.is_available:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{item.name} no está disponible",
            )
        link_result = await session.exec(
            select(MenuItemModifierLink).where(
                MenuItemModifierLink.tenant_id == tenant_id,
                MenuItemModifierLink.menu_item_id == item.id,
            )
        )
        links = list(link_result.all())
        links.sort(key=lambda row: row.display_order)
        selected_by_group = {
            block.group_id: list(block.selections)
            for block in (line.selected_modifiers or [])
        }
        chosen: list[dict[str, Any]] = []
        unit_price = item.base_price
        for link in links:
            group = await owned(
                session,
                MenuModifierGroup,
                link.modifier_group_id,
                tenant_id,
                "No se encontró el grupo de variantes",
            )
            if not group.is_active:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"El grupo «{group.name}» no está activo",
                )
            selections = selected_by_group.get(group.id, [])
            units: list[tuple[MenuModifierOption, int]] = []
            seen_options: set[UUID] = set()
            for selection in selections:
                quantity = int(selection.quantity or 1)
                if quantity < 1:
                    continue
                option = await owned(
                    session,
                    MenuModifierOption,
                    selection.option_id,
                    tenant_id,
                    f"Opción inválida en «{group.name}»",
                )
                if option.modifier_group_id != group.id:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                        detail=f"Opción inválida en «{group.name}»",
                    )
                if not option.is_available:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"{option.name} no está disponible",
                    )
                if not group.allow_option_quantity:
                    if quantity != 1:
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                            detail=f"«{group.name}» no permite cantidades por opción",
                        )
                    if option.id in seen_options:
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                            detail=f"Opción duplicada en «{group.name}»",
                        )
                elif quantity > group.max_quantity_per_option:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                        detail=(
                            f"Máximo {group.max_quantity_per_option} de "
                            f"«{option.name}» en «{group.name}»"
                        ),
                    )
                seen_options.add(option.id)
                units.append((option, quantity))
            total_qty = sum(qty for _, qty in units)
            if total_qty < group.min_selections:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Completa las opciones de «{group.name}»",
                )
            if total_qty > group.max_selections:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Seleccionaste demasiadas opciones en «{group.name}»",
                )
            free_remaining = max(0, group.free_selections_limit)
            for option, quantity in units:
                charge_units = 0
                free_units = 0
                for _ in range(quantity):
                    if free_remaining > 0:
                        free_remaining -= 1
                        free_units += 1
                    else:
                        charge_units += 1
                charge = option.price_delta * charge_units
                unit_price += charge
                label = (
                    f"{quantity}x {option.name}"
                    if quantity > 1
                    else option.name
                )
                if charge > 0:
                    label = f"{label} (+${charge:.2f})"
                chosen.append(
                    {
                        "group_id": str(group.id),
                        "group_name": group.name,
                        "option_id": str(option.id),
                        "option_name": option.name,
                        "quantity": quantity,
                        "price_delta": str(option.price_delta),
                        "charge": str(charge),
                        "label": label,
                        "recipe_id": str(option.recipe_id) if option.recipe_id else None,
                    }
                )
        line_total = unit_price * line.quantity
        subtotal += line_total
        snapshot.append(
            {
                "menu_item_id": str(item.id),
                "name": item.name,
                "quantity": line.quantity,
                "unit_price": str(unit_price),
                "line_total": str(line_total),
                "notes": clean_text(line.notes, limit=500),
                "recipe_id": str(item.recipe_id) if item.recipe_id else None,
                "variants": chosen,
            }
        )
    return snapshot, subtotal


async def _upsert_lead(
    session: AsyncSession, tenant_id: UUID, name: str, phone: str
) -> Lead:
    result = await session.exec(
        select(Lead).where(Lead.tenant_id == tenant_id, Lead.whatsapp_phone == phone)
    )
    lead = result.first()
    if lead is None:
        lead = Lead(
            tenant_id=tenant_id,
            full_name=name,
            phone=phone,
            whatsapp_phone=phone,
            source=LeadSource.MICRO_LANDING,
        )
        session.add(lead)
        await session.flush()
        return lead
    lead.full_name = name
    lead.phone = phone
    session.add(lead)
    await session.flush()
    return lead


async def _next_order_number(session: AsyncSession, tenant_id: UUID) -> str:
    result = await session.exec(
        select(func.count()).where(RestaurantOrder.tenant_id == tenant_id)
    )
    total = int(result.one() or 0)
    return f"ORD-{total + 1001}"


async def _by_token(session: AsyncSession, public_token: UUID) -> RestaurantOrder:
    result = await session.exec(
        select(RestaurantOrder).where(RestaurantOrder.public_token == public_token)
    )
    order = result.first()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="No se encontró el pedido"
        )
    return order


async def _settle_inventory(
    session: AsyncSession, tenant: Tenant, order: RestaurantOrder
) -> None:
    warehouse_result = await session.exec(
        select(Warehouse).where(
            Warehouse.tenant_id == tenant.id, Warehouse.is_primary.is_(True)
        )
    )
    warehouse = warehouse_result.first()
    if warehouse is None:
        warehouse_result = await session.exec(
            select(Warehouse).where(Warehouse.tenant_id == tenant.id)
        )
        warehouse = warehouse_result.first()
    if warehouse is None:
        order.inventory_settled = True
        session.add(order)
        return
    needs: dict[UUID, float] = {}
    for line in order.items_json or []:
        quantity = float(line.get("quantity") or 0)
        recipe_id = line.get("recipe_id")
        if recipe_id and quantity > 0:
            for need in await explosion_for_recipe(
                session, tenant.id, UUID(str(recipe_id)), quantity
            ):
                needs[need.ingredient_id] = needs.get(need.ingredient_id, 0.0) + float(
                    need.gross_qty
                )
        for variant in line.get("variants") or []:
            variant_recipe = variant.get("recipe_id")
            variant_qty = float(variant.get("quantity") or 1) * quantity
            if variant_recipe and variant_qty > 0:
                for need in await explosion_for_recipe(
                    session, tenant.id, UUID(str(variant_recipe)), variant_qty
                ):
                    needs[need.ingredient_id] = needs.get(
                        need.ingredient_id, 0.0
                    ) + float(need.gross_qty)
    if needs:
        try:
            await sell_physical(
                session,
                tenant_id=tenant.id,
                warehouse_id=warehouse.id,
                quantities=needs,
                reference_id=order.id,
            )
        except HTTPException:
            # Kitchen can still accept; stock shortage should not block service.
            pass
    order.inventory_settled = True
    session.add(order)


def _tracking_url(slug: str, public_token: UUID) -> str:
    base = settings.IBISTRO_PUBLIC_BASE_URL.rstrip("/")
    return f"{base}/c/{slug}/order/{public_token}"


def _order_read(order: RestaurantOrder, slug: str) -> RestaurantOrderRead:
    return RestaurantOrderRead(
        id=order.id,
        order_number=order.order_number,
        public_token=order.public_token,
        customer_name=order.customer_name,
        customer_phone=order.customer_phone,
        fulfillment_type=order.fulfillment_type,
        delivery_zone_id=order.delivery_zone_id,
        delivery_address=order.delivery_address,
        address_line1=order.address_line1,
        address_line2=order.address_line2,
        neighborhood=order.neighborhood,
        city=order.city,
        state=order.state,
        postal_code=order.postal_code,
        country=order.country or "México",
        address_notes=order.address_notes or order.delivery_references,
        latitude=order.latitude,
        longitude=order.longitude,
        place_id=order.place_id,
        delivery_references=order.delivery_references or order.address_notes or "",
        items_json=list(order.items_json or []),
        subtotal=order.subtotal,
        delivery_fee=order.delivery_fee,
        tax_amount=order.tax_amount,
        total_amount=order.total_amount,
        payment_method=order.payment_method,
        payment_status=order.payment_status,
        receipt_file_url=order.receipt_file_url,
        status=order.status,
        customer_notes=order.customer_notes,
        scheduled_for=order.scheduled_for,
        created_at=order.created_at,
        tracking_url=_tracking_url(slug, order.public_token) if slug else "",
    )


def status_label(value: RestaurantOrderStatus) -> str:
    return {
        RestaurantOrderStatus.NEW: "Recibido",
        RestaurantOrderStatus.ACCEPTED: "Aceptado",
        RestaurantOrderStatus.PREPARING: "En preparación",
        RestaurantOrderStatus.READY: "Listo",
        RestaurantOrderStatus.OUT_FOR_DELIVERY: "En camino",
        RestaurantOrderStatus.DELIVERED: "Entregado",
        RestaurantOrderStatus.CANCELLED: "Cancelado",
    }.get(value, value.value)
