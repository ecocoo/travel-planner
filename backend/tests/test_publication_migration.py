"""Publication upgrade preserves legacy visits and rollback restores the old schema."""

import json
import os
import subprocess
import sys
from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import insert, select, text, update

from backend.app.infrastructure.db.models.tables import (
    author_route_publications,
    author_routes,
    cities,
    guide_profiles,
    places,
    trip_stops,
    trips,
    users,
)

pytestmark = pytest.mark.integration
ROOT = Path(__file__).resolve().parents[2]


def migrate(engine, *command):
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "backend/alembic.ini", *command],
        cwd=ROOT,
        env={
            **os.environ,
            "DATABASE_URL": engine.url.render_as_string(hide_password=False),
        },
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr


def test_publication_upgrade_and_rollback_with_legacy_data(postgres_database):
    migrate(postgres_database, "downgrade", "d3e4f5a6b7c8")
    city = json.loads((ROOT / "data/knowledge/cities.json").read_text())[0]
    place = next(
        p
        for p in json.loads((ROOT / "data/knowledge/places.json").read_text())
        if p["city_id"] == city["id"] and p["parent_place_id"] is None
    )
    user_id, trip_id, stop_id, route_id, custom_id = [uuid4() for _ in range(5)]
    with postgres_database.begin() as connection:
        connection.execute(
            insert(cities).values(
                id=city["id"],
                name=city["name"],
                timezone=city["timezone"],
                payload=city,
            )
        )
        connection.execute(
            insert(places).values(
                id=place["id"],
                city_id=city["id"],
                name=place["name"],
                entity_type=place["entity_type"],
                record_status=place["record_status"],
                route_ready=place["route_ready"],
                payload=place,
            )
        )
        connection.execute(
            insert(users).values(
                id=user_id,
                name="Гид",
                email="migration@example.com",
                password_hash="test-hash",
                role="guide",
            )
        )
        connection.execute(
            insert(guide_profiles).values(user_id=user_id, description="Профиль")
        )
        connection.execute(
            insert(trips).values(
                id=trip_id,
                owner_id=user_id,
                city_id=city["id"],
                title="Старая поездка",
                start_date=date(2026, 12, 7),
                end_date=date(2026, 12, 7),
            )
        )
        connection.execute(
            insert(trip_stops).values(
                id=stop_id,
                trip_id=trip_id,
                day_number=1,
                position=1,
                place_id=place["id"],
                notes="Заметка",
                pinned=True,
            )
        )
        connection.execute(
            insert(author_routes).values(
                id=route_id, owner_id=user_id, city_id=city["id"], title="Черновик"
            )
        )
    migrate(postgres_database, "upgrade", "head")
    with postgres_database.begin() as connection:
        row = (
            connection.execute(select(trip_stops).where(trip_stops.c.id == stop_id))
            .mappings()
            .one()
        )
        assert row["notes"] == "Заметка" and row["pinned"] is True
        assert row["name"] is None and row["description"] == ""
        connection.execute(
            insert(trip_stops).values(
                id=custom_id,
                trip_id=trip_id,
                day_number=1,
                position=2,
                name="Своя точка",
                latitude=55,
                longitude=37,
            )
        )
        connection.execute(
            insert(author_route_publications).values(
                route_id=route_id, version=1, payload={}
            )
        )
        connection.execute(
            update(author_routes)
            .where(author_routes.c.id == route_id)
            .values(
                status="published",
                published_version=1,
                published_revision=2,
                revision=2,
            )
        )
    migrate(postgres_database, "downgrade", "d3e4f5a6b7c8")
    with postgres_database.connect() as connection:
        assert list(connection.scalars(select(trip_stops.c.id))) == [stop_id]
        assert (
            connection.scalar(select(trips.c.revision).where(trips.c.id == trip_id))
            == 2
        )
        assert (
            connection.scalar(select(trips.c.title).where(trips.c.id == trip_id))
            == "Старая поездка"
        )
        assert connection.scalar(select(guide_profiles.c.description)) == "Профиль"
        assert connection.scalar(select(author_routes.c.status)) == "draft"
        assert (
            connection.scalar(
                text("SELECT place_id FROM trip_stops WHERE id=:id"), {"id": stop_id}
            )
            == place["id"]
        )
    migrate(postgres_database, "upgrade", "head")
    migrate(postgres_database, "check")
