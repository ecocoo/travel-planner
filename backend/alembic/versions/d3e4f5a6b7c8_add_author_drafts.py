"""Add private author route drafts and their stops."""

import sqlalchemy as sa
from alembic import op

revision = "d3e4f5a6b7c8"
down_revision = "c2d3e4f5a6b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "author_routes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("city_id", sa.String(), sa.ForeignKey("cities.id"), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.String(10000), nullable=False, server_default=""),
        sa.Column("cover_url", sa.String(2083)),
        sa.Column("status", sa.String(20), nullable=False, server_default="draft"),
        sa.Column(
            "days_count", sa.Integer(), nullable=False, server_default=sa.text("1")
        ),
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
        sa.CheckConstraint("status = 'draft'", name="author_route_draft_status"),
        sa.CheckConstraint(
            "days_count BETWEEN 1 AND 366", name="valid_author_route_days"
        ),
        sa.CheckConstraint("revision > 0", name="positive_author_route_revision"),
    )
    op.create_index("ix_author_routes_owner_id", "author_routes", ["owner_id"])
    op.create_table(
        "author_route_categories",
        sa.Column(
            "route_id",
            sa.Uuid(),
            sa.ForeignKey("author_routes.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "category_id", sa.String(), sa.ForeignKey("categories.id"), primary_key=True
        ),
    )
    op.create_table(
        "author_route_stops",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "route_id",
            sa.Uuid(),
            sa.ForeignKey("author_routes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("day_number", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("place_id", sa.String(), sa.ForeignKey("places.id")),
        sa.Column("name", sa.String(200)),
        sa.Column("latitude", sa.Float()),
        sa.Column("longitude", sa.Float()),
        sa.Column("description", sa.String(4000), nullable=False, server_default=""),
        sa.Column(
            "recommendations", sa.String(2000), nullable=False, server_default=""
        ),
        sa.Column("duration_minutes", sa.Integer()),
        sa.Column("visit_mode", sa.String(20)),
        sa.UniqueConstraint(
            "route_id", "day_number", "position", name="unique_author_stop_position"
        ),
        sa.CheckConstraint(
            "day_number BETWEEN 1 AND 366 AND position > 0",
            name="valid_author_stop_position",
        ),
        sa.CheckConstraint(
            "duration_minutes BETWEEN 1 AND 1440", name="valid_author_stop_duration"
        ),
        sa.CheckConstraint(
            "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180",
            name="valid_author_coordinates",
        ),
        sa.CheckConstraint(
            "(place_id IS NOT NULL AND name IS NULL "
            "AND latitude IS NULL AND longitude IS NULL) OR "
            "(place_id IS NULL AND name IS NOT NULL "
            "AND latitude IS NOT NULL AND longitude IS NOT NULL)",
            name="valid_author_stop_source",
        ),
    )


def downgrade() -> None:
    op.drop_table("author_route_stops")
    op.drop_table("author_route_categories")
    op.drop_table("author_routes")
