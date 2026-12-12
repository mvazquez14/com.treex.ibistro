from uuid import UUID

from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse

from app.api.deps import CurrentSuperuser, SessionDep
from app.core.config import settings
from app.schemas.platform import (
    CloneCatalogOut,
    ImpersonateOut,
    PlatformOverviewOut,
    PlatformSettingOut,
    PlatformSettingUpdate,
    PlatformTenantOut,
    PlatformTenantUpdate,
    ProviderTypeIn,
    ProviderTypeOut,
    ProviderTypeUpdate,
    ServiceCategoryIn,
    ServiceCategoryOut,
    ServiceCategoryUpdate,
)
from app.services import admin_panel, platform_admin, platform_settings
from app.services.impersonation import sign_impersonation

router = APIRouter(prefix="/platform", tags=["platform"])


def _cookie_secure() -> bool:
    return not settings.FRONTEND_HOST.startswith("http://localhost")


@router.get("/overview", response_model=PlatformOverviewOut)
async def get_overview(
    session: SessionDep, _actor: CurrentSuperuser
) -> PlatformOverviewOut:
    return await platform_admin.overview(session)


@router.get("/tenants", response_model=list[PlatformTenantOut])
async def get_tenants(
    session: SessionDep,
    _actor: CurrentSuperuser,
    q: str | None = Query(default=None),
    provider_type: str | None = Query(default=None),
    plan: str | None = Query(default=None),
    verified: str | None = Query(default=None),
) -> list[PlatformTenantOut]:
    return await platform_admin.list_tenants(
        session, q=q, provider_type=provider_type, plan=plan, verified=verified
    )


@router.patch("/tenants/{tenant_id}", response_model=PlatformTenantOut)
async def patch_tenant(
    session: SessionDep,
    actor: CurrentSuperuser,
    tenant_id: UUID,
    data: PlatformTenantUpdate,
) -> PlatformTenantOut:
    saved = await platform_admin.patch_tenant(session, tenant_id, data)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="update_tenant",
        target_tenant_id=saved.id,
        detail={"verified": str(saved.is_verified_concierge)},
    )
    await session.commit()
    return saved


@router.post("/tenants/{tenant_id}/impersonate", response_model=ImpersonateOut)
async def impersonate_tenant(
    session: SessionDep,
    actor: CurrentSuperuser,
    tenant_id: UUID,
    response: Response,
) -> ImpersonateOut:
    tenant = await admin_panel.require_provider(session, tenant_id)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="impersonate",
        target_tenant_id=tenant.id,
        detail={"slug": tenant.slug},
    )
    await session.commit()
    response.set_cookie(
        key=settings.IMPERSONATION_COOKIE_NAME,
        value=sign_impersonation(
            str(actor["nuna_org_id"]), tenant.id, tenant.business_name
        ),
        httponly=True,
        samesite="lax",
        secure=_cookie_secure(),
        path="/",
        max_age=8 * 60 * 60,
    )
    return ImpersonateOut(redirect_url="/dashboard/")


@router.post("/tenants/{tenant_id}/clone-catalog", response_model=CloneCatalogOut)
async def clone_tenant_catalog(
    session: SessionDep,
    actor: CurrentSuperuser,
    tenant_id: UUID,
) -> CloneCatalogOut:
    result = await admin_panel.clone_for_tenant(session, tenant_id)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="clone_templates",
        target_tenant_id=tenant_id,
        detail={
            "ingredients": str(result.ingredients),
            "recipes": str(result.recipes),
        },
    )
    await session.commit()
    return CloneCatalogOut(ingredients=result.ingredients, recipes=result.recipes)


@router.post("/impersonate/stop")
async def stop_impersonation_api(
    session: SessionDep, actor: CurrentSuperuser
) -> JSONResponse:
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="stop_impersonation",
        target_tenant_id=None,
        detail={},
    )
    await session.commit()
    response = JSONResponse({"redirect_url": "/dashboard/admin/tenants"})
    response.delete_cookie(key=settings.IMPERSONATION_COOKIE_NAME, path="/")
    return response


@router.get("/service-categories", response_model=list[ServiceCategoryOut])
async def get_service_categories(
    session: SessionDep,
    _actor: CurrentSuperuser,
    q: str | None = Query(default=None),
    provider_type: str | None = Query(default=None),
) -> list[ServiceCategoryOut]:
    return await platform_admin.list_categories(
        session, q=q, provider_type=provider_type
    )


@router.post("/service-categories", response_model=ServiceCategoryOut)
async def post_service_category(
    session: SessionDep,
    actor: CurrentSuperuser,
    data: ServiceCategoryIn,
) -> ServiceCategoryOut:
    saved = await platform_admin.create_category(session, data)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="upsert_category",
        target_tenant_id=None,
        detail={"category_id": str(saved.id), "name": saved.name},
    )
    await session.commit()
    return saved


@router.patch("/service-categories/{category_id}", response_model=ServiceCategoryOut)
async def patch_service_category(
    session: SessionDep,
    actor: CurrentSuperuser,
    category_id: UUID,
    data: ServiceCategoryUpdate,
) -> ServiceCategoryOut:
    saved = await platform_admin.patch_category(session, category_id, data)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="upsert_category",
        target_tenant_id=None,
        detail={"category_id": str(saved.id), "name": saved.name},
    )
    await session.commit()
    return saved


@router.delete("/service-categories/{category_id}")
async def delete_service_category(
    session: SessionDep,
    actor: CurrentSuperuser,
    category_id: UUID,
) -> JSONResponse:
    await platform_admin.delete_category(session, category_id)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="delete_category",
        target_tenant_id=None,
        detail={"category_id": str(category_id)},
    )
    await session.commit()
    return JSONResponse({"ok": True})


@router.get("/provider-types", response_model=list[ProviderTypeOut])
async def get_provider_types(
    session: SessionDep, _actor: CurrentSuperuser
) -> list[ProviderTypeOut]:
    return await platform_admin.list_provider_types(session)


@router.post("/provider-types", response_model=ProviderTypeOut)
async def post_provider_type(
    session: SessionDep,
    actor: CurrentSuperuser,
    data: ProviderTypeIn,
) -> ProviderTypeOut:
    saved = await platform_admin.create_provider_type(session, data)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="create_provider_type",
        target_tenant_id=None,
        detail={"code": saved.code, "label": saved.label},
    )
    await session.commit()
    return saved


@router.patch("/provider-types/{type_id}", response_model=ProviderTypeOut)
async def patch_provider_type(
    session: SessionDep,
    actor: CurrentSuperuser,
    type_id: UUID,
    data: ProviderTypeUpdate,
) -> ProviderTypeOut:
    saved = await platform_admin.patch_provider_type(session, type_id, data)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="update_provider_type",
        target_tenant_id=None,
        detail={"code": saved.code, "label": saved.label},
    )
    await session.commit()
    return saved


@router.get("/settings", response_model=PlatformSettingOut)
async def get_platform_settings(
    session: SessionDep, _actor: CurrentSuperuser
) -> PlatformSettingOut:
    return await platform_settings.read_settings(session)


@router.patch("/settings", response_model=PlatformSettingOut)
async def patch_platform_settings(
    session: SessionDep,
    actor: CurrentSuperuser,
    data: PlatformSettingUpdate,
) -> PlatformSettingOut:
    before = await platform_settings.read_settings(session)
    saved = await platform_settings.update_settings(session, data)
    await admin_panel.write_audit(
        session,
        actor_nuna_org_id=str(actor["nuna_org_id"]),
        actor_email=str(actor["email"]),
        action="update_platform_maps_settings",
        target_tenant_id=None,
        detail={
            "google_maps_api_key": saved.google_maps_api_key_masked,
            "previous_key": before.google_maps_api_key_masked,
            "default_map_lat": str(saved.default_map_lat),
            "default_map_lng": str(saved.default_map_lng),
        },
    )
    await session.commit()
    return saved
