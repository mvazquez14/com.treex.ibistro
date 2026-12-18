from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field

from app.api.deps import CurrentActiveTenant, SessionDep, require_active_plan
from app.models import Tenant
from app.services.menu_photos import delete_upload, save_tenant_logo
from app.services.onboarding_service import update_business_profile
from app.services.provider_types import normalize_provider_types

router = APIRouter(
    prefix="/operations",
    tags=["operations"],
    dependencies=[Depends(require_active_plan)],
)


class BusinessProfile(BaseModel):
    business_name: str
    rfc: str
    slug: str
    logo_url: str | None
    address: str
    address_line1: str | None = None
    address_line2: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str = "México"
    address_notes: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None
    whatsapp_phone: str
    contact_phone: str
    min_guests: int
    max_guests: int
    accepts_cash: bool
    accepts_transfer: bool
    transfer_instructions: str
    show_prices_public: bool
    service_duration_minutes: int
    travel_buffer_minutes: int
    provider_types: list[str]
    requires_recipes: bool
    security_deposit_amount: float
    category_tags: list[str]


class BusinessProfileUpdate(BaseModel):
    address: str
    address_line1: str | None = None
    address_line2: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str | None = "México"
    address_notes: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None
    whatsapp_phone: str
    contact_phone: str
    min_guests: int = Field(ge=1)
    max_guests: int = Field(ge=1)
    accepts_cash: bool
    accepts_transfer: bool
    transfer_instructions: str = ""
    show_prices_public: bool = True
    service_duration_minutes: int = Field(default=120, ge=30, le=720)
    travel_buffer_minutes: int = Field(default=60, ge=0, le=360)
    provider_types: list[str] = Field(default_factory=lambda: ["catering"])
    requires_recipes: bool = True
    security_deposit_amount: float = 0
    category_tags: list[str] = Field(default_factory=list)


def _profile(tenant: Tenant) -> BusinessProfile:
    return BusinessProfile(
        business_name=tenant.business_name,
        rfc=tenant.rfc,
        slug=tenant.slug,
        logo_url=tenant.logo_url,
        address=tenant.address,
        address_line1=tenant.address_line1,
        address_line2=tenant.address_line2,
        neighborhood=tenant.neighborhood,
        city=tenant.city,
        state=tenant.state,
        postal_code=tenant.postal_code,
        country=tenant.country or "México",
        address_notes=tenant.address_notes,
        latitude=tenant.latitude,
        longitude=tenant.longitude,
        place_id=tenant.place_id,
        whatsapp_phone=tenant.whatsapp_phone,
        contact_phone=tenant.contact_phone,
        min_guests=tenant.min_guests,
        max_guests=tenant.max_guests,
        accepts_cash=tenant.accepts_cash,
        accepts_transfer=tenant.accepts_transfer,
        transfer_instructions=tenant.transfer_instructions,
        show_prices_public=tenant.show_prices_public,
        service_duration_minutes=tenant.service_duration_minutes,
        travel_buffer_minutes=tenant.travel_buffer_minutes,
        provider_types=normalize_provider_types(tenant.provider_types),
        requires_recipes=tenant.requires_recipes,
        security_deposit_amount=float(tenant.security_deposit_amount),
        category_tags=list(tenant.category_tags),
    )


@router.get("/ping")
async def operations_ping(tenant: CurrentActiveTenant) -> dict[str, str]:
    return {"tenant_id": str(tenant.id), "slug": tenant.slug}


@router.get("/profile", response_model=BusinessProfile)
async def read_profile(tenant: CurrentActiveTenant) -> BusinessProfile:
    return _profile(tenant)


@router.patch("/profile", response_model=BusinessProfile)
async def patch_profile(
    body: BusinessProfileUpdate,
    tenant: CurrentActiveTenant,
    session: SessionDep,
) -> BusinessProfile:
    saved = await update_business_profile(
        session,
        tenant,
        address=body.address,
        address_line1=body.address_line1,
        address_line2=body.address_line2,
        neighborhood=body.neighborhood,
        city=body.city,
        state=body.state,
        postal_code=body.postal_code,
        country=body.country,
        address_notes=body.address_notes,
        latitude=body.latitude,
        longitude=body.longitude,
        place_id=body.place_id,
        whatsapp_phone=body.whatsapp_phone,
        contact_phone=body.contact_phone,
        min_guests=body.min_guests,
        max_guests=body.max_guests,
        accepts_cash=body.accepts_cash,
        accepts_transfer=body.accepts_transfer,
        transfer_instructions=body.transfer_instructions,
        show_prices_public=body.show_prices_public,
        service_duration_minutes=body.service_duration_minutes,
        travel_buffer_minutes=body.travel_buffer_minutes,
        provider_types=body.provider_types,
        requires_recipes=body.requires_recipes,
        security_deposit_amount=body.security_deposit_amount,
        category_tags=body.category_tags,
    )
    return _profile(saved)


@router.post("/profile/logo", response_model=BusinessProfile)
async def upload_profile_logo(
    tenant: CurrentActiveTenant,
    session: SessionDep,
    logo: UploadFile = File(),
) -> BusinessProfile:
    previous = tenant.logo_url
    logo_url = await save_tenant_logo(tenant.id, logo)
    tenant.logo_url = logo_url
    session.add(tenant)
    await session.commit()
    await session.refresh(tenant)
    if previous and previous != logo_url and previous.startswith("/uploads/logos/"):
        delete_upload(previous)
    return _profile(tenant)


@router.post("/tutorial/complete")
async def complete_tutorial(
    tenant: CurrentActiveTenant,
    session: SessionDep,
) -> dict[str, bool]:
    if not tenant.tutorial_completed:
        tenant.tutorial_completed = True
        session.add(tenant)
        await session.commit()
        await session.refresh(tenant)
    return {"tutorial_completed": True}
