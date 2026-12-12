"""Platform maps settings and geo columns on addresses.

Revision ID: c3d5f7a82b14
Revises: b2c4e8f91a03
Create Date: 2026-12-10
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c3d5f7a82b14"
down_revision = "b2c4e8f91a03"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "platform_setting",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "google_maps_api_key",
            sa.String(length=255),
            nullable=False,
            server_default="",
        ),
        sa.Column(
            "default_map_lat",
            sa.Float(),
            nullable=False,
            server_default="20.6767",
        ),
        sa.Column(
            "default_map_lng",
            sa.Float(),
            nullable=False,
            server_default="-103.3475",
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )

    for table in ("tenant", "quote", "reservation", "restaurant_order"):
        op.add_column(table, sa.Column("latitude", sa.Float(), nullable=True))
        op.add_column(table, sa.Column("longitude", sa.Float(), nullable=True))
        op.add_column(
            table, sa.Column("place_id", sa.String(length=255), nullable=True)
        )


def downgrade() -> None:
    for table in ("restaurant_order", "reservation", "quote", "tenant"):
        op.drop_column(table, "place_id")
        op.drop_column(table, "longitude")
        op.drop_column(table, "latitude")
    op.drop_table("platform_setting")
