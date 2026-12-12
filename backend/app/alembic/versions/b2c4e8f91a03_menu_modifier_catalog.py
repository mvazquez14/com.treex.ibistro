"""Reusable menu modifier groups; migrate from per-item variants.

Revision ID: b2c4e8f91a03
Revises: a1b2c3d4e5f6
Create Date: 2026-12-10
"""

from __future__ import annotations

import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "b2c4e8f91a03"
down_revision = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "menu_modifier_group",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("min_selections", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_selections", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "allow_option_quantity",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
        sa.Column(
            "max_quantity_per_option",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
        sa.Column(
            "free_selections_limit",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenant.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_menu_modifier_group_tenant_id", "menu_modifier_group", ["tenant_id"]
    )

    op.create_table(
        "menu_modifier_option",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("modifier_group_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column(
            "price_delta",
            sa.Numeric(12, 2),
            nullable=False,
            server_default="0",
        ),
        sa.Column("recipe_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("is_available", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenant.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["modifier_group_id"],
            ["menu_modifier_group.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["recipe_id"], ["recipe.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_menu_modifier_option_tenant_id", "menu_modifier_option", ["tenant_id"]
    )
    op.create_index(
        "ix_menu_modifier_option_modifier_group_id",
        "menu_modifier_option",
        ["modifier_group_id"],
    )

    op.create_table(
        "menu_item_modifier_link",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("menu_item_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("modifier_group_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenant.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["menu_item_id"], ["menu_item.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["modifier_group_id"],
            ["menu_modifier_group.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "menu_item_id",
            "modifier_group_id",
            name="uq_menu_item_modifier_link",
        ),
    )
    op.create_index(
        "ix_menu_item_modifier_link_tenant_id",
        "menu_item_modifier_link",
        ["tenant_id"],
    )
    op.create_index(
        "ix_menu_item_modifier_link_menu_item_id",
        "menu_item_modifier_link",
        ["menu_item_id"],
    )
    op.create_index(
        "ix_menu_item_modifier_link_modifier_group_id",
        "menu_item_modifier_link",
        ["modifier_group_id"],
    )

    bind = op.get_bind()
    groups = bind.execute(
        sa.text(
            """
            SELECT id, tenant_id, menu_item_id, name, min_selections, max_selections,
                   display_order
            FROM menu_item_variant_group
            ORDER BY display_order, name
            """
        )
    ).mappings().all()

    for group in groups:
        bind.execute(
            sa.text(
                """
                INSERT INTO menu_modifier_group (
                    id, tenant_id, name, description, min_selections, max_selections,
                    allow_option_quantity, max_quantity_per_option, free_selections_limit,
                    is_active, display_order
                ) VALUES (
                    :id, :tenant_id, :name, '', :min_selections, :max_selections,
                    false, 1, 0, true, :display_order
                )
                """
            ),
            {
                "id": group["id"],
                "tenant_id": group["tenant_id"],
                "name": group["name"],
                "min_selections": group["min_selections"],
                "max_selections": group["max_selections"],
                "display_order": group["display_order"],
            },
        )
        bind.execute(
            sa.text(
                """
                INSERT INTO menu_item_modifier_link (
                    id, tenant_id, menu_item_id, modifier_group_id, display_order
                ) VALUES (
                    :id, :tenant_id, :menu_item_id, :modifier_group_id, :display_order
                )
                """
            ),
            {
                "id": uuid.uuid4(),
                "tenant_id": group["tenant_id"],
                "menu_item_id": group["menu_item_id"],
                "modifier_group_id": group["id"],
                "display_order": group["display_order"],
            },
        )

    options = bind.execute(
        sa.text(
            """
            SELECT id, tenant_id, variant_group_id, name, price_delta, recipe_id,
                   is_available, display_order
            FROM menu_item_variant_option
            ORDER BY display_order, name
            """
        )
    ).mappings().all()
    for option in options:
        bind.execute(
            sa.text(
                """
                INSERT INTO menu_modifier_option (
                    id, tenant_id, modifier_group_id, name, price_delta, recipe_id,
                    is_available, display_order
                ) VALUES (
                    :id, :tenant_id, :modifier_group_id, :name, :price_delta, :recipe_id,
                    :is_available, :display_order
                )
                """
            ),
            {
                "id": option["id"],
                "tenant_id": option["tenant_id"],
                "modifier_group_id": option["variant_group_id"],
                "name": option["name"],
                "price_delta": option["price_delta"],
                "recipe_id": option["recipe_id"],
                "is_available": option["is_available"],
                "display_order": option["display_order"],
            },
        )

    op.drop_table("menu_item_variant_option")
    op.drop_table("menu_item_variant_group")


def downgrade() -> None:
    op.create_table(
        "menu_item_variant_group",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("menu_item_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("min_selections", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("max_selections", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenant.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["menu_item_id"], ["menu_item.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_menu_item_variant_group_tenant_id",
        "menu_item_variant_group",
        ["tenant_id"],
    )
    op.create_index(
        "ix_menu_item_variant_group_menu_item_id",
        "menu_item_variant_group",
        ["menu_item_id"],
    )

    op.create_table(
        "menu_item_variant_option",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("variant_group_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column(
            "price_delta", sa.Numeric(12, 2), nullable=False, server_default="0"
        ),
        sa.Column("recipe_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("is_available", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenant.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["variant_group_id"],
            ["menu_item_variant_group.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(["recipe_id"], ["recipe.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_menu_item_variant_option_tenant_id",
        "menu_item_variant_option",
        ["tenant_id"],
    )
    op.create_index(
        "ix_menu_item_variant_option_variant_group_id",
        "menu_item_variant_option",
        ["variant_group_id"],
    )

    op.drop_table("menu_item_modifier_link")
    op.drop_table("menu_modifier_option")
    op.drop_table("menu_modifier_group")
