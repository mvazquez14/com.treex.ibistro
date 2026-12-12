"""Add scheduled_for to restaurant_order.

Revision ID: a1b2c3d4e5f6
Revises: f3a9c2d81b07
Create Date: 2026-12-10
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "a1b2c3d4e5f6"
down_revision = "f3a9c2d81b07"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "restaurant_order",
        sa.Column("scheduled_for", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_restaurant_order_scheduled_for",
        "restaurant_order",
        ["scheduled_for"],
    )


def downgrade() -> None:
    op.drop_index("ix_restaurant_order_scheduled_for", table_name="restaurant_order")
    op.drop_column("restaurant_order", "scheduled_for")
