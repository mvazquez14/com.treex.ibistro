"""Platform provider type config table + seed.

Revision ID: d4e6f8a91c25
Revises: c3d5f7a82b14
Create Date: 2026-12-10
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d4e6f8a91c25"
down_revision: Union[str, None] = "c3d5f7a82b14"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Seed mirrors backend/app/services/provider_types.py PROVIDER_TYPE_CONFIGS
_SEED = [
    (
        "catering",
        "Catering y Banquetes",
        True,
        True,
        False,
        "PER_GUEST",
        "Menú y Costos",
        "Cotiza tu evento",
        "Invitados",
        ["catering", "banquete", "taquiza", "taquizas", "banquetes"],
    ),
    (
        "event_venue",
        "Terrazas y Salones de Eventos",
        False,
        True,
        True,
        "PER_EVENT",
        "Renta y Paquetes",
        "Renta el espacio ideal",
        "Invitados",
        ["terraza", "salón", "salon", "jardín", "jardin", "hacienda", "venue", "espacio"],
    ),
    (
        "decoration",
        "Decoración y Ambientación",
        False,
        False,
        False,
        "PER_EVENT",
        "Catálogo y Paquetes",
        "Ambienta tu evento",
        "Invitados",
        ["decoración", "decoracion", "ambientación", "ambientacion"],
    ),
    (
        "furniture_rental",
        "Mobiliario y Carpas",
        False,
        True,
        False,
        "PER_UNIT",
        "Catálogo y Paquetes",
        "Renta el mobiliario ideal",
        "Invitados",
        ["mobiliario", "carpa", "sillas", "mesas", "renta"],
    ),
    (
        "audio_lighting",
        "Audio e Iluminación",
        False,
        False,
        False,
        "PER_EVENT",
        "Catálogo y Paquetes",
        "Ilumina y suena tu evento",
        "Invitados",
        ["audio", "iluminación", "iluminacion", "dj", "sonido"],
    ),
    (
        "floral_design",
        "Diseño Floral",
        False,
        False,
        False,
        "PER_EVENT",
        "Catálogo y Paquetes",
        "Flores para tu evento",
        "Invitados",
        ["floral", "flores", "arreglos"],
    ),
    (
        "bar_mixology",
        "Bar y Mixología",
        False,
        True,
        False,
        "PER_GUEST",
        "Catálogo y Paquetes",
        "Bar para tu evento",
        "Invitados",
        ["bar", "mixología", "mixologia", "coctelería", "cocteleria"],
    ),
    (
        "photo_video",
        "Foto y Video",
        False,
        False,
        False,
        "PER_EVENT",
        "Catálogo y Paquetes",
        "Captura tu evento",
        "Invitados",
        ["foto", "video", "fotografía", "fotografia"],
    ),
    (
        "restaurant",
        "Restaurante",
        True,
        False,
        False,
        "PER_UNIT",
        "Menú y Carta",
        "Ordena a domicilio o recoge",
        "Comensales",
        ["restaurante", "comida", "delivery", "domicilio", "tacos", "pizza", "sushi", "bbq", "mariscos", "dark kitchen"],
    ),
]


def upgrade() -> None:
    op.create_table(
        "platform_provider_type",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=80), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("supports_recipes", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("requires_capacity", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "supports_security_deposit",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("default_pricing_type", sa.String(length=40), nullable=False, server_default="PER_GUEST"),
        sa.Column("nav_section_label", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("landing_headline", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("guest_count_label", sa.String(length=80), nullable=False, server_default="Invitados"),
        sa.Column(
            "concierge_keywords",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code"),
    )
    op.create_index(
        op.f("ix_platform_provider_type_code"),
        "platform_provider_type",
        ["code"],
        unique=True,
    )

    bind = op.get_bind()
    import uuid
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    for row in _SEED:
        bind.execute(
            sa.text(
                """
                INSERT INTO platform_provider_type (
                    id, code, label, supports_recipes, requires_capacity,
                    supports_security_deposit, default_pricing_type, nav_section_label,
                    landing_headline, guest_count_label, concierge_keywords, is_active, updated_at
                ) VALUES (
                    :id, :code, :label, :supports_recipes, :requires_capacity,
                    :supports_security_deposit, :default_pricing_type, :nav_section_label,
                    :landing_headline, :guest_count_label, CAST(:concierge_keywords AS jsonb),
                    true, :updated_at
                )
                """
            ),
            {
                "id": str(uuid.uuid4()),
                "code": row[0],
                "label": row[1],
                "supports_recipes": row[2],
                "requires_capacity": row[3],
                "supports_security_deposit": row[4],
                "default_pricing_type": row[5],
                "nav_section_label": row[6],
                "landing_headline": row[7],
                "guest_count_label": row[8],
                "concierge_keywords": __import__("json").dumps(row[9]),
                "updated_at": now,
            },
        )


def downgrade() -> None:
    op.drop_index(op.f("ix_platform_provider_type_code"), table_name="platform_provider_type")
    op.drop_table("platform_provider_type")
