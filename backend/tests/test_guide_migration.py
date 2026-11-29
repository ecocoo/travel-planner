"""Guide schema rollback leaves accounts, guest tokens and trips intact."""

import os
import subprocess
import sys
from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import insert, select, text

from backend.app.infrastructure.db.models.tables import (
    author_route_categories,
    author_route_stops,
    author_routes,
    categories,
    cities,
    guest_sessions,
    guide_profile_categories,
    guide_profile_cities,
    guide_profiles,
    trips,
    users,
)

pytestmark = pytest.mark.integration
ROOT = Path(__file__).resolve().parents[2]


def test_guide_migration_rollback_preserves_existing_data(postgres_database):
    user_id, guest_id, trip_id = uuid4(), uuid4(), uuid4()
    with postgres_database.begin() as connection:
        connection.execute(
            insert(cities).values(
                id="kazan",
                name="Казань",
                timezone="Europe/Moscow",
                payload={},
            )
        )
        connection.execute(insert(categories).values(id="history", name="История"))
        connection.execute(
            insert(users).values(
                id=user_id,
                name="Гид",
                email="guide-migration@example.com",
                password_hash="test-hash",
                role="guide",
            )
        )
        connection.execute(insert(users).values(id=guest_id))
        connection.execute(
            insert(guest_sessions).values(id=guest_id, token_hash="a" * 64)
        )
        connection.execute(
            insert(trips).values(
                id=trip_id,
                owner_id=guest_id,
                city_id="kazan",
                title="Поездка",
                start_date=date(2026, 12, 1),
                end_date=date(2026, 12, 1),
            )
        )
        connection.execute(
            insert(guide_profiles).values(user_id=user_id, description="Описание")
        )
        connection.execute(
            insert(guide_profile_cities).values(user_id=user_id, city_id="kazan")
        )
        connection.execute(
            insert(guide_profile_categories).values(
                user_id=user_id, category_id="history"
            )
        )
        draft_id = uuid4()
        connection.execute(
            insert(author_routes).values(
                id=draft_id, owner_id=user_id, city_id="kazan", title="Черновик"
            )
        )
        connection.execute(
            insert(author_route_categories).values(
                route_id=draft_id, category_id="history"
            )
        )
        connection.execute(
            insert(author_route_stops).values(
                id=uuid4(),
                route_id=draft_id,
                day_number=1,
                position=1,
                name="Своя точка",
                latitude=55,
                longitude=37,
            )
        )
    for command in [
        ("downgrade", "c2d3e4f5a6b7"),
        ("downgrade", "a7b8c9d0e1f2"),
        ("upgrade", "head"),
        ("check",),
    ]:
        result = subprocess.run(
            [sys.executable, "-m", "alembic", "-c", "backend/alembic.ini", *command],
            cwd=ROOT,
            env={
                **os.environ,
                "DATABASE_URL": postgres_database.url.render_as_string(
                    hide_password=False
                ),
            },
            capture_output=True,
            text=True,
            timeout=30,
        )
        assert result.returncode == 0, result.stderr
        if command == ("downgrade", "c2d3e4f5a6b7"):
            with postgres_database.connect() as connection:
                assert (
                    connection.scalar(select(guide_profiles.c.description))
                    == "Описание"
                )
        with postgres_database.connect() as connection:
            assert (
                connection.scalar(select(users.c.email).where(users.c.id == user_id))
                == "guide-migration@example.com"
            )
            assert (
                connection.scalar(
                    select(guest_sessions.c.token_hash).where(
                        guest_sessions.c.id == guest_id
                    )
                )
                == "a" * 64
            )
            assert (
                connection.scalar(select(trips.c.owner_id).where(trips.c.id == trip_id))
                == guest_id
            )
    with postgres_database.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM guide_profiles")) == 0

        assert connection.scalar(text("SELECT count(*) FROM author_routes")) == 0
