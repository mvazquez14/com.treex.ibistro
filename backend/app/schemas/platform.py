from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class PlatformSettingOut(BaseModel):
    id: UUID
    google_maps_api_key: str = ""
    google_maps_api_key_masked: str = ""
    default_map_lat: float = 20.6767
    default_map_lng: float = -103.3475
    updated_at: datetime
    has_api_key: bool = False


class PlatformSettingUpdate(BaseModel):
    google_maps_api_key: str | None = None
    default_map_lat: float | None = Field(default=None, ge=-90, le=90)
    default_map_lng: float | None = Field(default=None, ge=-180, le=180)


class MapsConfigOut(BaseModel):
    google_maps_api_key: str = ""
    default_lat: float = 20.6767
    default_lng: float = -103.3475
    enabled: bool = False


class PlatformAuditOut(BaseModel):
    id: UUID
    actor_email: str
    action: str
    target_tenant_id: UUID | None = None
    detail: dict[str, str] = Field(default_factory=dict)
    created_at: datetime


class PlatformOverviewOut(BaseModel):
    total_tenants: int
    active_plan_tenants: int
    verified_concierge_tenants: int
    by_provider_type: dict[str, int] = Field(default_factory=dict)
    recent_audits: list[PlatformAuditOut] = Field(default_factory=list)
    modules: list[str] = Field(default_factory=list)
    module_labels: dict[str, str] = Field(default_factory=dict)


class PlatformTenantOut(BaseModel):
    id: UUID
    business_name: str
    slug: str
    contact_phone: str = ""
    whatsapp_phone: str = ""
    provider_types: list[str] = Field(default_factory=list)
    has_active_plan: bool
    is_verified_concierge: bool
    concierge_priority_score: int
    enabled_modules: list[str] = Field(default_factory=list)


class PlatformTenantUpdate(BaseModel):
    is_verified_concierge: bool | None = None
    concierge_priority_score: int | None = Field(default=None, ge=0)
    enabled_modules: list[str] | None = None


class ImpersonateOut(BaseModel):
    redirect_url: str = "/dashboard/"


class CloneCatalogOut(BaseModel):
    ingredients: int = 0
    recipes: int = 0
    packages: int = 0
    extras: int = 0


class ServiceCategoryOut(BaseModel):
    id: UUID
    name: str
    slug: str
    icon: str = ""
    provider_type: str | None = None
    provider_types: list[str] = Field(default_factory=list)
    is_active: bool = True


class ServiceCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    icon: str = ""
    provider_types: list[str] = Field(default_factory=list)
    is_active: bool = True


class ServiceCategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    icon: str | None = None
    provider_types: list[str] | None = None
    is_active: bool | None = None


class ProviderTypeOut(BaseModel):
    id: UUID
    code: str
    label: str
    supports_recipes: bool
    requires_capacity: bool
    supports_security_deposit: bool
    default_pricing_type: str
    nav_section_label: str = ""
    landing_headline: str = ""
    guest_count_label: str = "Invitados"
    concierge_keywords: list[str] = Field(default_factory=list)
    is_active: bool = True
    updated_at: datetime


class ProviderTypeIn(BaseModel):
    code: str = Field(min_length=2, max_length=80)
    label: str = Field(min_length=1, max_length=120)
    supports_recipes: bool = False
    requires_capacity: bool = False
    supports_security_deposit: bool = False
    default_pricing_type: str = "PER_GUEST"
    nav_section_label: str = ""
    landing_headline: str = ""
    guest_count_label: str = "Invitados"
    concierge_keywords: list[str] = Field(default_factory=list)
    is_active: bool = True


class ProviderTypeUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=120)
    supports_recipes: bool | None = None
    requires_capacity: bool | None = None
    supports_security_deposit: bool | None = None
    default_pricing_type: str | None = None
    nav_section_label: str | None = None
    landing_headline: str | None = None
    guest_count_label: str | None = None
    concierge_keywords: list[str] | None = None
    is_active: bool | None = None
