"""JSON Platform Admin APIs — tenants, categories, overview, provider types."""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.models.enums import PricingType
from app.models.platform import PlatformAuditLog, PlatformProviderType
from app.models.tenant import ServiceCategory, Tenant
from app.schemas.platform import (
    PlatformAuditOut,
    PlatformOverviewOut,
    PlatformTenantOut,
    PlatformTenantUpdate,
    ProviderTypeIn,
    ProviderTypeOut,
    ProviderTypeUpdate,
    ServiceCategoryIn,
    ServiceCategoryOut,
    ServiceCategoryUpdate,
)
from app.services import admin_panel
from app.services.catalog_common import clean_name
from app.services.concierge import MASTER_CATALOG_ORG_ID
from app.services.provider_types import (
    ProviderTypeConfig,
    apply_config_cache,
    slugify_code,
)
def _tenant_out(row: Tenant) -> PlatformTenantOut:
    return PlatformTenantOut(
        id=row.id,
        business_name=row.business_name,
        slug=row.slug,
        contact_phone=row.contact_phone or "",
        whatsapp_phone=row.whatsapp_phone or "",
        provider_types=list(row.provider_types or []),
        has_active_plan=row.has_active_plan,
        is_verified_concierge=row.is_verified_concierge,
        concierge_priority_score=row.concierge_priority_score,
        enabled_modules=list(row.enabled_modules or []),
    )


def _category_out(row: ServiceCategory) -> ServiceCategoryOut:
    types = list(row.provider_types or [])
    if not types and row.provider_type:
        types = [row.provider_type]
    return ServiceCategoryOut(
        id=row.id,
        name=row.name,
        slug=row.slug,
        icon=row.icon or "",
        provider_type=row.provider_type,
        provider_types=types,
        is_active=row.is_active,
    )


def _provider_out(row: PlatformProviderType) -> ProviderTypeOut:
    return ProviderTypeOut(
        id=row.id,
        code=row.code,
        label=row.label,
        supports_recipes=row.supports_recipes,
        requires_capacity=row.requires_capacity,
        supports_security_deposit=row.supports_security_deposit,
        default_pricing_type=row.default_pricing_type,
        nav_section_label=row.nav_section_label,
        landing_headline=row.landing_headline,
        guest_count_label=row.guest_count_label,
        concierge_keywords=list(row.concierge_keywords or []),
        is_active=row.is_active,
        updated_at=row.updated_at,
    )


def _row_to_config(row: PlatformProviderType) -> ProviderTypeConfig:
    pricing = row.default_pricing_type
    try:
        pricing_enum = PricingType(pricing)
    except ValueError:
        pricing_enum = PricingType.PER_GUEST
    return ProviderTypeConfig(
        code=row.code,
        label=row.label,
        supports_recipes=row.supports_recipes,
        requires_capacity=row.requires_capacity,
        supports_security_deposit=row.supports_security_deposit,
        default_pricing_type=pricing_enum,
        nav_section_label=row.nav_section_label,
        landing_headline=row.landing_headline,
        guest_count_label=row.guest_count_label,
        concierge_keywords=tuple(row.concierge_keywords or ()),
    )


async def refresh_provider_cache(session: AsyncSession) -> None:
    result = await session.exec(select(PlatformProviderType))
    rows = list(result.all())
    if not rows:
        return
    apply_config_cache({row.code: _row_to_config(row) for row in rows if row.is_active})


async def list_tenants(
    session: AsyncSession,
    *,
    q: str | None = None,
    provider_type: str | None = None,
    plan: str | None = None,
    verified: str | None = None,
) -> list[PlatformTenantOut]:
    result = await session.exec(select(Tenant))
    rows = [
        row
        for row in result.all()
        if row.nuna_org_id != MASTER_CATALOG_ORG_ID
    ]
    needle = (q or "").strip().lower()
    out: list[PlatformTenantOut] = []
    for row in rows:
        if needle:
            hay = " ".join(
                [
                    row.business_name or "",
                    row.slug or "",
                    row.whatsapp_phone or "",
                    row.contact_phone or "",
                ]
            ).lower()
            if needle not in hay:
                continue
        types = list(row.provider_types or [])
        if provider_type and provider_type not in types:
            continue
        if plan == "active" and not row.has_active_plan:
            continue
        if plan == "inactive" and row.has_active_plan:
            continue
        if verified == "yes" and not row.is_verified_concierge:
            continue
        if verified == "no" and row.is_verified_concierge:
            continue
        out.append(_tenant_out(row))
    out.sort(key=lambda item: item.business_name.lower())
    return out


async def patch_tenant(
    session: AsyncSession, tenant_id: UUID, data: PlatformTenantUpdate
) -> PlatformTenantOut:
    tenant = await admin_panel.require_provider(session, tenant_id)
    verified = (
        data.is_verified_concierge
        if data.is_verified_concierge is not None
        else tenant.is_verified_concierge
    )
    score = (
        data.concierge_priority_score
        if data.concierge_priority_score is not None
        else tenant.concierge_priority_score
    )
    modules = (
        data.enabled_modules
        if data.enabled_modules is not None
        else list(tenant.enabled_modules or [])
    )
    updated = await admin_panel.update_tenant(
        session,
        tenant_id,
        is_verified_concierge=verified,
        concierge_priority_score=score,
        enabled_modules=modules,
    )
    return _tenant_out(updated)


async def overview(session: AsyncSession) -> PlatformOverviewOut:
    result = await session.exec(select(Tenant))
    tenants = [
        row
        for row in result.all()
        if row.nuna_org_id != MASTER_CATALOG_ORG_ID
    ]
    by_type: Counter[str] = Counter()
    active = 0
    verified = 0
    for row in tenants:
        if row.has_active_plan:
            active += 1
        if row.is_verified_concierge:
            verified += 1
        for code in row.provider_types or []:
            by_type[str(code)] += 1
    audits = await session.exec(select(PlatformAuditLog))
    audit_rows = sorted(audits.all(), key=lambda item: item.created_at, reverse=True)[:20]
    recent = [
        PlatformAuditOut(
            id=item.id,
            actor_email=item.actor_email,
            action=item.action,
            target_tenant_id=item.target_tenant_id,
            detail={str(k): str(v) for k, v in (item.detail or {}).items()},
            created_at=item.created_at,
        )
        for item in audit_rows
    ]
    return PlatformOverviewOut(
        total_tenants=len(tenants),
        active_plan_tenants=active,
        verified_concierge_tenants=verified,
        by_provider_type=dict(by_type),
        recent_audits=recent,
        modules=list(admin_panel.KNOWN_MODULES),
        module_labels=dict(admin_panel.MODULE_LABELS),
    )


async def list_categories(
    session: AsyncSession,
    *,
    q: str | None = None,
    provider_type: str | None = None,
) -> list[ServiceCategoryOut]:
    result = await session.exec(select(ServiceCategory))
    rows = list(result.all())
    needle = (q or "").strip().lower()
    out: list[ServiceCategoryOut] = []
    for row in rows:
        item = _category_out(row)
        if needle and needle not in f"{item.name} {item.slug}".lower():
            continue
        if provider_type and provider_type not in item.provider_types:
            continue
        out.append(item)
    out.sort(key=lambda item: item.name.lower())
    return out


async def create_category(
    session: AsyncSession, data: ServiceCategoryIn
) -> ServiceCategoryOut:
    types = [item.strip() for item in data.provider_types if item.strip()]
    row = await admin_panel.save_category(
        session,
        category_id=None,
        name=data.name,
        icon=data.icon,
        is_active=data.is_active,
        provider_types=types,
    )
    return _category_out(row)


async def patch_category(
    session: AsyncSession, category_id: UUID, data: ServiceCategoryUpdate
) -> ServiceCategoryOut:
    found = await session.get(ServiceCategory, category_id)
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró la categoría",
        )
    name = data.name if data.name is not None else found.name
    icon = data.icon if data.icon is not None else found.icon
    is_active = data.is_active if data.is_active is not None else found.is_active
    types = (
        [item.strip() for item in data.provider_types if item.strip()]
        if data.provider_types is not None
        else list(found.provider_types or [])
    )
    row = await admin_panel.save_category(
        session,
        category_id=category_id,
        name=name,
        icon=icon,
        is_active=is_active,
        provider_types=types,
    )
    return _category_out(row)


async def delete_category(session: AsyncSession, category_id: UUID) -> None:
    found = await session.get(ServiceCategory, category_id)
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró la categoría",
        )
    await session.delete(found)
    await session.flush()


async def list_provider_types(session: AsyncSession) -> list[ProviderTypeOut]:
    await refresh_provider_cache(session)
    result = await session.exec(select(PlatformProviderType))
    rows = list(result.all())
    rows.sort(key=lambda row: row.label.lower())
    return [_provider_out(row) for row in rows]


async def create_provider_type(
    session: AsyncSession, data: ProviderTypeIn
) -> ProviderTypeOut:
    code = slugify_code(data.code)
    existing = await session.exec(
        select(PlatformProviderType).where(PlatformProviderType.code == code)
    )
    if existing.first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ese giro ya existe",
        )
    row = PlatformProviderType(
        code=code,
        label=clean_name(data.label, limit=120),
        supports_recipes=data.supports_recipes,
        requires_capacity=data.requires_capacity,
        supports_security_deposit=data.supports_security_deposit,
        default_pricing_type=data.default_pricing_type or "PER_GUEST",
        nav_section_label=data.nav_section_label[:120],
        landing_headline=data.landing_headline[:255],
        guest_count_label=data.guest_count_label[:80] or "Invitados",
        concierge_keywords=[item.strip() for item in data.concierge_keywords if item.strip()],
        is_active=data.is_active,
        updated_at=datetime.now(timezone.utc),
    )
    session.add(row)
    await session.flush()
    await refresh_provider_cache(session)
    return _provider_out(row)


async def patch_provider_type(
    session: AsyncSession, type_id: UUID, data: ProviderTypeUpdate
) -> ProviderTypeOut:
    row = await session.get(PlatformProviderType, type_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No se encontró el giro",
        )
    if data.label is not None:
        row.label = clean_name(data.label, limit=120)
    if data.supports_recipes is not None:
        row.supports_recipes = data.supports_recipes
    if data.requires_capacity is not None:
        row.requires_capacity = data.requires_capacity
    if data.supports_security_deposit is not None:
        row.supports_security_deposit = data.supports_security_deposit
    if data.default_pricing_type is not None:
        row.default_pricing_type = data.default_pricing_type
    if data.nav_section_label is not None:
        row.nav_section_label = data.nav_section_label[:120]
    if data.landing_headline is not None:
        row.landing_headline = data.landing_headline[:255]
    if data.guest_count_label is not None:
        row.guest_count_label = data.guest_count_label[:80] or "Invitados"
    if data.concierge_keywords is not None:
        row.concierge_keywords = [
            item.strip() for item in data.concierge_keywords if item.strip()
        ]
    if data.is_active is not None:
        row.is_active = data.is_active
    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    await session.flush()
    await refresh_provider_cache(session)
    return _provider_out(row)
