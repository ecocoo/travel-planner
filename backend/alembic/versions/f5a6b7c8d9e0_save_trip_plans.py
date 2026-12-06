"""Persist trip preferences and the last saved planning result."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "f5a6b7c8d9e0"
down_revision = "e4f5a6b7c8d9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("trips", sa.Column("preferences", JSONB))
    op.add_column("trips", sa.Column("saved_plan", JSONB))
    op.add_column(
        "trips",
        sa.Column(
            "plan_stale", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )


def downgrade() -> None:
    op.drop_column("trips", "plan_stale")
    op.drop_column("trips", "saved_plan")
    op.drop_column("trips", "preferences")
