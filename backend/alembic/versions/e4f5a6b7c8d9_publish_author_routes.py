"""Publish immutable author route versions and support custom trip stops."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "e4f5a6b7c8d9"
down_revision = "d3e4f5a6b7c8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "author_routes",
        sa.Column(
            "published_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )
    op.add_column("author_routes", sa.Column("published_revision", sa.Integer()))
    op.drop_constraint("author_route_draft_status", "author_routes", type_="check")
    op.create_check_constraint(
        "author_route_draft_status", "author_routes", "status IN ('draft', 'published')"
    )
    op.create_check_constraint(
        "valid_published_version", "author_routes", "published_version >= 0"
    )
    op.create_table(
        "author_route_publications",
        sa.Column(
            "route_id",
            sa.Uuid(),
            sa.ForeignKey("author_routes.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("payload", JSONB, nullable=False),
        sa.Column(
            "published_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("version > 0", name="positive_publication_version"),
    )
    op.add_column("trips", sa.Column("source_author_route", JSONB))
    op.alter_column("trip_stops", "place_id", existing_type=sa.String(), nullable=True)
    for name, column_type in [
        ("name", sa.String(200)),
        ("latitude", sa.Float()),
        ("longitude", sa.Float()),
    ]:
        op.add_column("trip_stops", sa.Column(name, column_type))
    op.add_column(
        "trip_stops",
        sa.Column("description", sa.String(4000), nullable=False, server_default=""),
    )
    op.add_column(
        "trip_stops",
        sa.Column(
            "recommendations", sa.String(2000), nullable=False, server_default=""
        ),
    )
    op.create_check_constraint(
        "valid_trip_stop_coordinates",
        "trip_stops",
        "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180",
    )
    op.create_check_constraint(
        "valid_trip_stop_source",
        "trip_stops",
        "(place_id IS NOT NULL AND name IS NULL "
        "AND latitude IS NULL AND longitude IS NULL) OR "
        "(place_id IS NULL AND name IS NOT NULL "
        "AND latitude IS NOT NULL AND longitude IS NOT NULL)",
    )


def downgrade() -> None:
    # The previous schema can store catalogue visits only.
    op.execute("""
        UPDATE trips SET revision = revision + 1, updated_at = now()
        WHERE source_author_route IS NOT NULL OR id IN (
            SELECT trip_id FROM trip_stops
            WHERE place_id IS NULL OR description <> '' OR recommendations <> ''
        )
    """)
    op.execute("DELETE FROM trip_stops WHERE place_id IS NULL")
    op.drop_constraint("valid_trip_stop_source", "trip_stops", type_="check")
    op.drop_constraint("valid_trip_stop_coordinates", "trip_stops", type_="check")
    for name in ["recommendations", "description", "longitude", "latitude", "name"]:
        op.drop_column("trip_stops", name)
    op.alter_column("trip_stops", "place_id", existing_type=sa.String(), nullable=False)
    op.drop_column("trips", "source_author_route")
    op.drop_table("author_route_publications")
    op.execute("UPDATE author_routes SET status = 'draft'")
    op.drop_constraint("valid_published_version", "author_routes", type_="check")
    op.drop_constraint("author_route_draft_status", "author_routes", type_="check")
    op.create_check_constraint(
        "author_route_draft_status", "author_routes", "status = 'draft'"
    )
    op.drop_column("author_routes", "published_revision")
    op.drop_column("author_routes", "published_version")
