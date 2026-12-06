from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    MetaData,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData()

cities = Table(
    "cities",
    metadata,
    Column("id", String, primary_key=True),
    Column("name", String, nullable=False),
    Column("timezone", String, nullable=False),
    Column("payload", JSONB, nullable=False),
)

categories = Table(
    "categories",
    metadata,
    Column("id", String, primary_key=True),
    Column("name", String, nullable=False),
)

places = Table(
    "places",
    metadata,
    Column("id", String, primary_key=True),
    Column("city_id", String, ForeignKey("cities.id"), nullable=False, index=True),
    Column("name", String, nullable=False),
    Column("entity_type", String, nullable=False),
    Column("latitude", Float),
    Column("longitude", Float),
    Column(
        "parent_place_id",
        String,
        ForeignKey("places.id", deferrable=True, initially="DEFERRED"),
    ),
    Column("record_status", String, nullable=False),
    Column("route_ready", Boolean, nullable=False),
    Column("payload", JSONB, nullable=False),
    CheckConstraint("latitude BETWEEN -90 AND 90", name="valid_latitude"),
    CheckConstraint("longitude BETWEEN -180 AND 180", name="valid_longitude"),
)

place_categories = Table(
    "place_categories",
    metadata,
    Column(
        "place_id",
        String,
        ForeignKey("places.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "category_id", String, ForeignKey("categories.id"), primary_key=True, index=True
    ),
)

route_templates = Table(
    "route_templates",
    metadata,
    Column("id", String, primary_key=True),
    Column("city_id", String, ForeignKey("cities.id"), nullable=False, index=True),
    Column("name", String, nullable=False),
    Column("status", String, nullable=False),
    Column("route_ready", Boolean, nullable=False),
    Column("payload", JSONB, nullable=False),
)

route_template_stops = Table(
    "route_template_stops",
    metadata,
    Column(
        "route_id",
        String,
        ForeignKey("route_templates.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("day_number", Integer, primary_key=True),
    Column("position", Integer, primary_key=True),
    Column("place_id", String, ForeignKey("places.id"), nullable=False),
    CheckConstraint("day_number > 0 AND position > 0", name="positive_stop_position"),
)


users = Table(
    "users",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("name", String(100)),
    Column("email", String(254), unique=True),
    Column("password_hash", String),
    Column("role", String(20), nullable=False, server_default="traveler"),
    Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    CheckConstraint("role IN ('traveler', 'guide')", name="valid_user_role"),
    CheckConstraint(
        "(email IS NULL AND name IS NULL AND password_hash IS NULL "
        "AND role = 'traveler') "
        "OR (email IS NOT NULL AND name IS NOT NULL AND password_hash IS NOT NULL)",
        name="complete_user_account",
    ),
)

auth_sessions = Table(
    "auth_sessions",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column(
        "user_id",
        Uuid,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    Column("expires_at", DateTime(timezone=True), nullable=False),
)

guest_sessions = Table(
    "guest_sessions",
    metadata,
    Column("id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("claimed_by", Uuid, ForeignKey("users.id", ondelete="CASCADE")),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
)

trips = Table(
    "trips",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column(
        "owner_id",
        Uuid,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("city_id", String, ForeignKey("cities.id"), nullable=False),
    Column("title", String(200), nullable=False),
    Column("start_date", Date, nullable=False),
    Column("end_date", Date, nullable=False),
    Column("revision", Integer, nullable=False, server_default=text("1")),
    Column("source_template", JSONB),
    Column("source_author_route", JSONB),
    Column("preferences", JSONB),
    Column("saved_plan", JSONB),
    Column("plan_stale", Boolean, nullable=False, server_default=text("false")),
    Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    Column(
        "updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    CheckConstraint(
        "end_date >= start_date AND end_date - start_date < 366",
        name="valid_trip_dates",
    ),
    CheckConstraint("revision > 0", name="positive_trip_revision"),
)

trip_stops = Table(
    "trip_stops",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column("trip_id", Uuid, ForeignKey("trips.id", ondelete="CASCADE"), nullable=False),
    Column("day_number", Integer, nullable=False),
    Column("position", Integer, nullable=False),
    Column("place_id", String, ForeignKey("places.id")),
    Column("name", String(200)),
    Column("latitude", Float),
    Column("longitude", Float),
    Column("description", String(4000), nullable=False, server_default=""),
    Column("recommendations", String(2000), nullable=False, server_default=""),
    Column("duration_minutes", Integer),
    Column("notes", String(2000), nullable=False, server_default=""),
    Column("pinned", Boolean, nullable=False, server_default=text("false")),
    Column("visit_mode", String(20)),
    UniqueConstraint(
        "trip_id", "day_number", "position", name="unique_trip_stop_position"
    ),
    CheckConstraint(
        "day_number BETWEEN 1 AND 366 AND position > 0", name="valid_trip_stop_position"
    ),
    CheckConstraint(
        "duration_minutes BETWEEN 1 AND 1440", name="valid_trip_stop_duration"
    ),
    CheckConstraint(
        "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180",
        name="valid_trip_stop_coordinates",
    ),
    CheckConstraint(
        "(place_id IS NOT NULL AND name IS NULL "
        "AND latitude IS NULL AND longitude IS NULL) OR "
        "(place_id IS NULL AND name IS NOT NULL "
        "AND latitude IS NOT NULL AND longitude IS NOT NULL)",
        name="valid_trip_stop_source",
    ),
)


guide_profiles = Table(
    "guide_profiles",
    metadata,
    Column(
        "user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    ),
    Column("description", String(2000), nullable=False, server_default=""),
    Column("photo_url", String(2083)),
    Column("telegram_username", String(32)),
    Column("phone", String(16)),
    Column("revision", Integer, nullable=False, server_default=text("1")),
    Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    Column(
        "updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    CheckConstraint("revision > 0", name="positive_guide_profile_revision"),
)

guide_profile_cities = Table(
    "guide_profile_cities",
    metadata,
    Column(
        "user_id",
        Uuid,
        ForeignKey("guide_profiles.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("city_id", String, ForeignKey("cities.id"), primary_key=True),
)

guide_profile_categories = Table(
    "guide_profile_categories",
    metadata,
    Column(
        "user_id",
        Uuid,
        ForeignKey("guide_profiles.user_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("category_id", String, ForeignKey("categories.id"), primary_key=True),
)


author_routes = Table(
    "author_routes",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column(
        "owner_id",
        Uuid,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("city_id", String, ForeignKey("cities.id"), nullable=False),
    Column("title", String(200), nullable=False),
    Column("description", String(10000), nullable=False, server_default=""),
    Column("cover_url", String(2083)),
    Column("status", String(20), nullable=False, server_default="draft"),
    Column("days_count", Integer, nullable=False, server_default=text("1")),
    Column("revision", Integer, nullable=False, server_default=text("1")),
    Column(
        "created_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    Column(
        "updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()
    ),
    Column("published_version", Integer, nullable=False, server_default=text("0")),
    Column("published_revision", Integer),
    CheckConstraint(
        "status IN ('draft', 'published')", name="author_route_draft_status"
    ),
    CheckConstraint("published_version >= 0", name="valid_published_version"),
    CheckConstraint("days_count BETWEEN 1 AND 366", name="valid_author_route_days"),
    CheckConstraint("revision > 0", name="positive_author_route_revision"),
)

author_route_categories = Table(
    "author_route_categories",
    metadata,
    Column(
        "route_id",
        Uuid,
        ForeignKey("author_routes.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("category_id", String, ForeignKey("categories.id"), primary_key=True),
)

author_route_stops = Table(
    "author_route_stops",
    metadata,
    Column("id", Uuid, primary_key=True),
    Column(
        "route_id",
        Uuid,
        ForeignKey("author_routes.id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("day_number", Integer, nullable=False),
    Column("position", Integer, nullable=False),
    Column("place_id", String, ForeignKey("places.id")),
    Column("name", String(200)),
    Column("latitude", Float),
    Column("longitude", Float),
    Column("description", String(4000), nullable=False, server_default=""),
    Column("recommendations", String(2000), nullable=False, server_default=""),
    Column("duration_minutes", Integer),
    Column("visit_mode", String(20)),
    UniqueConstraint(
        "route_id", "day_number", "position", name="unique_author_stop_position"
    ),
    CheckConstraint(
        "day_number BETWEEN 1 AND 366 AND position > 0",
        name="valid_author_stop_position",
    ),
    CheckConstraint(
        "duration_minutes BETWEEN 1 AND 1440", name="valid_author_stop_duration"
    ),
    CheckConstraint(
        "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180",
        name="valid_author_coordinates",
    ),
    CheckConstraint(
        "(place_id IS NOT NULL AND name IS NULL "
        "AND latitude IS NULL AND longitude IS NULL) OR "
        "(place_id IS NULL AND name IS NOT NULL "
        "AND latitude IS NOT NULL AND longitude IS NOT NULL)",
        name="valid_author_stop_source",
    ),
)


author_route_publications = Table(
    "author_route_publications",
    metadata,
    Column(
        "route_id",
        Uuid,
        ForeignKey("author_routes.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("version", Integer, primary_key=True),
    Column("payload", JSONB, nullable=False),
    Column(
        "published_at",
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    ),
    CheckConstraint("version > 0", name="positive_publication_version"),
)
