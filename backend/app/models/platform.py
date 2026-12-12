"""Platform governance records. Not a tenant operational table."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Column, DateTime, Float, String
from sqlmodel import Field, SQLModel

from app.models.columns import created_at_column, jsonb_column, utcnow, uuid_pk


class PlatformAuditLog(SQLModel, table=True):
    __tablename__ = "platform_audit_log"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, sa_column=uuid_pk())
    actor_nuna_org_id: str = Field(sa_column=Column(String(128), nullable=False))
    actor_email: str = Field(default="", sa_column=Column(String(255), nullable=False))
    action: str = Field(sa_column=Column(String(80), nullable=False))
    target_tenant_id: uuid.UUID | None = Field(default=None)
    detail: dict[str, Any] = Field(
        default_factory=dict,
        sa_column=jsonb_column("'{}'::jsonb"),
    )
    created_at: datetime = Field(default_factory=utcnow, sa_column=created_at_column())


class PlatformSetting(SQLModel, table=True):
    """Singleton platform configuration (Google Maps, etc.). No tenant_id."""

    __tablename__ = "platform_setting"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, sa_column=uuid_pk())
    google_maps_api_key: str = Field(default="", max_length=255)
    default_map_lat: float = Field(
        default=20.6767,
        sa_column=Column(Float, nullable=False, server_default="20.6767"),
    )
    default_map_lng: float = Field(
        default=-103.3475,
        sa_column=Column(Float, nullable=False, server_default="-103.3475"),
    )
    updated_at: datetime = Field(
        default_factory=utcnow,
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )


class PlatformProviderType(SQLModel, table=True):
    """Editable provider-type rules for Platform Admin. No tenant_id."""

    __tablename__ = "platform_provider_type"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, sa_column=uuid_pk())
    code: str = Field(max_length=80, unique=True, index=True)
    label: str = Field(max_length=120)
    supports_recipes: bool = Field(default=False)
    requires_capacity: bool = Field(default=False)
    supports_security_deposit: bool = Field(default=False)
    default_pricing_type: str = Field(default="PER_GUEST", max_length=40)
    nav_section_label: str = Field(default="", max_length=120)
    landing_headline: str = Field(default="", max_length=255)
    guest_count_label: str = Field(default="Invitados", max_length=80)
    concierge_keywords: list[str] = Field(
        default_factory=list,
        sa_column=jsonb_column("'[]'::jsonb"),
    )
    is_active: bool = Field(default=True)
    updated_at: datetime = Field(
        default_factory=utcnow,
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
