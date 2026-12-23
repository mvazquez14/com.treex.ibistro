"""Add structured extended address columns.

Revision ID: f6a8c1d03e47
Revises: e5f7a9b02c36
Create Date: 2026-12-17
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f6a8c1d03e47"
down_revision: Union[str, None] = "e5f7a9b02c36"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("tenant", "quote", "reservation", "restaurant_order")

COLUMNS: list[tuple[str, sa.types.TypeEngine]] = [
    ("address_line1", sa.String(length=255)),
    ("address_line2", sa.String(length=120)),
    ("neighborhood", sa.String(length=120)),
    ("city", sa.String(length=120)),
    ("state", sa.String(length=120)),
    ("postal_code", sa.String(length=20)),
    ("country", sa.String(length=80)),
    ("address_notes", sa.Text()),
]


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for table in TABLES:
        existing = {column["name"] for column in inspector.get_columns(table)}
        for name, col_type in COLUMNS:
            if name in existing:
                continue
            if name == "country":
                op.add_column(
                    table,
                    sa.Column(
                        name,
                        col_type,
                        nullable=False,
                        server_default="México",
                    ),
                )
            elif name == "address_notes":
                op.add_column(table, sa.Column(name, col_type, nullable=True))
            else:
                op.add_column(table, sa.Column(name, col_type, nullable=True))

    op.execute(
        """
        UPDATE restaurant_order
        SET address_notes = delivery_references
        WHERE (address_notes IS NULL OR address_notes = '')
          AND delivery_references IS NOT NULL
          AND delivery_references <> ''
        """
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        for name, _ in reversed(COLUMNS):
            op.drop_column(table, name)
