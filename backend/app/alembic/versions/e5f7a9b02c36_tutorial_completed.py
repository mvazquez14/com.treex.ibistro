"""Add tutorial_completed on tenant.

Existing onboarded merchants are marked complete so a deploy does not
force the guided tour. New / incomplete tenants keep tutorial_completed
false until they finish or skip DashboardTour.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e5f7a9b02c36"
down_revision: Union[str, None] = "d4e6f8a91c25"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("tenant")}
    if "tutorial_completed" not in columns:
        op.add_column(
            "tenant",
            sa.Column(
                "tutorial_completed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            ),
        )
        op.execute(
            "UPDATE tenant SET tutorial_completed = true "
            "WHERE onboarding_completed = true"
        )


def downgrade() -> None:
    op.drop_column("tenant", "tutorial_completed")
