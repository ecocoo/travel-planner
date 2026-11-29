"""Add guide profiles and their catalogue links."""

import sqlalchemy as sa
from alembic import op

revision = "c2d3e4f5a6b7"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "guide_profiles",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("description", sa.String(2000), nullable=False, server_default=""),
        sa.Column("photo_url", sa.String(2083)),
        sa.Column("telegram_username", sa.String(32)),
        sa.Column("phone", sa.String(16)),
        sa.Column(
            "revision", sa.Integer(), nullable=False, server_default=sa.text("1")
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("revision > 0", name="positive_guide_profile_revision"),
    )
    op.create_table(
        "guide_profile_cities",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("guide_profiles.user_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("city_id", sa.String(), sa.ForeignKey("cities.id"), primary_key=True),
    )
    op.create_table(
        "guide_profile_categories",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("guide_profiles.user_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "category_id", sa.String(), sa.ForeignKey("categories.id"), primary_key=True
        ),
    )


def downgrade() -> None:
    op.drop_table("guide_profile_categories")
    op.drop_table("guide_profile_cities")
    op.drop_table("guide_profiles")
