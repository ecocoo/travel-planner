"""Persist previews atomically, reuse preferences and invalidate edited programs."""

import copy
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import insert, select, text

from backend.app.infrastructure.db.models.tables import (
    categories,
    cities,
    place_categories,
    places,
    trip_stops,
    trips,
    users,
)

pytestmark = pytest.mark.integration
ROOT = Path(__file__).resolve().parents[2]
DATES = {"start_date": "2026-12-10", "end_date": "2026-12-11"}
PREFERENCES = {
    "preferred_categories": ["walking"],
    "day_start": "10:00",
    "day_end": "16:00",
    "max_stops_per_day": 2,
    "max_walking_minutes_per_day": 45,
}


@pytest.fixture(scope="module", autouse=True)
def catalogue(postgres_database):
    directory = ROOT / "data/knowledge"
    city = json.loads((directory / "cities.json").read_text())[0]
    records = [
        p
        for p in json.loads((directory / "places.json").read_text())
        if p["city_id"] == city["id"] and p["location"] and p["parent_place_id"] is None
    ][:2]
    with postgres_database.begin() as connection:
        connection.execute(
            insert(cities).values(
                id=city["id"],
                name=city["name"],
                timezone=city["timezone"],
                payload=city,
            )
        )
        connection.execute(insert(categories).values(id="walking", name="Прогулки"))
        for place in records:
            place = copy.deepcopy(place)
            place.update(
                categories=["walking"],
                visit_mode="outdoor",
                opening_hours={"weekly": None},
                seasonality={"months": None},
            )
            place["visit_duration"]["minutes"] = 30
            connection.execute(
                insert(places).values(
                    id=place["id"],
                    city_id=place["city_id"],
                    name=place["name"],
                    entity_type=place["entity_type"],
                    record_status=place["record_status"],
                    route_ready=False,
                    payload=place,
                )
            )
            connection.execute(
                insert(place_categories).values(
                    place_id=place["id"],
                    category_id="walking",
                )
            )
    return city["id"]


def guest(client):
    response = client.post("/api/v1/guest-sessions")
    assert response.status_code == 201, response.text
    return {"Authorization": "Bearer " + response.json()["access_token"]}


def generated_trip(client, city_id):
    headers = guest(client)
    response = client.post(
        "/api/v1/trips",
        headers=headers,
        json={
            "title": "План",
            "city_id": city_id,
            **DATES,
            "preferences": PREFERENCES,
        },
    )
    assert response.status_code == 201, response.text
    trip = response.json()
    assert trip["plan_status"] == "none" and trip["saved_plan"] is None
    response = client.post(
        "/api/v1/route-plans",
        headers=headers,
        json={
            "city_id": city_id,
            **DATES,
            "preferences": PREFERENCES,
        },
    )
    assert response.status_code == 200, response.text
    plan = response.json()
    assert any(day["stops"] for day in plan["days"])
    return headers, trip, plan


def save(client, headers, trip, plan):
    return client.put(
        f"/api/v1/trips/{trip['id']}/plan",
        headers=headers,
        json={
            "expected_revision": trip["revision"],
            "plan": plan,
        },
    )


def test_save_reopen_preferences_and_rebuild(api_client, catalogue):
    client = api_client
    headers, trip, plan = generated_trip(client, catalogue)
    response = save(client, headers, trip, plan)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["revision"] == 2 and saved["plan_status"] == "current"
    assert saved["saved_plan"]["result"] == plan
    assert saved["preferences"] == plan["preferences"]
    assert saved["saved_plan"]["saved_at"]
    reopened = client.get(f"/api/v1/trips/{trip['id']}", headers=headers).json()
    assert reopened == saved
    assert [s["id"] for day in saved["days"] for s in day["stops"]] == [
        s["id"] for day in plan["days"] for s in day["stops"]
    ]
    assert (
        client.get("/api/v1/trips", headers=headers).json()["items"][0]["plan_status"]
        == "current"
    )
    response = client.post(
        f"/api/v1/trips/{trip['id']}/itinerary/rebuild",
        headers=headers,
        json={"expected_revision": 2},
    )
    assert response.status_code == 200, response.text
    rebuilt = response.json()
    assert rebuilt["preferences"] == plan["preferences"]
    assert save(client, headers, saved, rebuilt).status_code == 200
    # The same preview cannot overwrite the newly saved revision.
    assert save(client, headers, saved, rebuilt).status_code == 409


@pytest.mark.parametrize(
    "change", ["title", "preferences", "dates", "itinerary", "stop", "delete"]
)
def test_edits_invalidate_only_the_saved_calculation(api_client, catalogue, change):
    client = api_client
    headers, trip, plan = generated_trip(client, catalogue)
    response = save(client, headers, trip, plan)
    assert response.status_code == 200, response.text
    saved = response.json()
    url = f"/api/v1/trips/{trip['id']}"
    revision = saved["revision"]
    if change == "itinerary":
        body = {"expected_revision": revision, "days": [{"day_number": 1, "stops": []}]}
        response = client.put(url + "/itinerary", headers=headers, json=body)
    elif change in {"stop", "delete"}:
        stop = next(s for day in saved["days"] for s in day["stops"])
        path = url + f"/itinerary/stops/{stop['id']}"
        if change == "delete":
            response = client.delete(
                path, headers=headers, params={"expected_revision": revision}
            )
        else:
            # Even resubmitting the same stop conservatively marks a manual edit.
            response = client.patch(
                path,
                headers=headers,
                json={
                    "expected_revision": revision,
                    "place_id": stop["place_id"],
                },
            )
    else:
        changes = {
            "title": {"title": "Другое название"},
            "preferences": {"preferences": {**PREFERENCES, "max_stops_per_day": 1}},
            "dates": {"end_date": "2026-12-12"},
        }
        response = client.patch(
            url,
            headers=headers,
            json={
                "expected_revision": revision,
                **changes[change],
            },
        )
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["plan_status"] == ("current" if change == "title" else "stale")
    assert result["saved_plan"]["result"] == plan
    assert result["saved_plan"]["status"] == result["plan_status"]


@pytest.mark.parametrize(
    "fault",
    [
        "city",
        "dates",
        "timezone",
        "trip",
        "revision",
        "duplicates",
        "foreign_place",
        "category",
    ],
)
def test_invalid_snapshot_cannot_change_trip(api_client, catalogue, fault):
    client = api_client
    headers, trip, original = generated_trip(client, catalogue)
    plan = copy.deepcopy(original)
    if fault == "city":
        plan["city_id"] = "missing"
    elif fault == "dates":
        plan["days"][0]["date"] = "2026-12-09"
    elif fault == "timezone":
        plan["timezone"] = "UTC"
    elif fault == "trip":
        plan["trip_id"] = str(uuid4())
    elif fault == "revision":
        plan["expected_revision"] = 500
    elif fault == "duplicates":
        day = next(day for day in plan["days"] if day["stops"])
        day["stops"].append(copy.deepcopy(day["stops"][0]))
    elif fault == "foreign_place":
        next(s for day in plan["days"] for s in day["stops"])["place_id"] = "missing"
    elif fault == "category":
        plan["preferences"]["preferred_categories"] = ["missing"]
    response = save(client, headers, trip, plan)
    assert response.status_code in {409, 422}, response.text
    assert client.get(f"/api/v1/trips/{trip['id']}", headers=headers).json() == trip


def test_owner_conflicts_and_concurrent_save(api_client, catalogue):
    client = api_client
    headers, trip, plan = generated_trip(client, catalogue)
    assert save(client, guest(client), trip, plan).status_code == 404
    with ThreadPoolExecutor(2) as workers:
        results = list(
            workers.map(lambda _: save(client, headers, trip, plan), range(2))
        )
    assert sorted(response.status_code for response in results) == [200, 409]
    assert (
        client.get(f"/api/v1/trips/{trip['id']}", headers=headers).json()["revision"]
        == 2
    )


def test_failure_rolls_back_program_and_snapshot(
    api_client, catalogue, postgres_database
):
    client = api_client
    headers, trip, plan = generated_trip(client, catalogue)
    with postgres_database.begin() as connection:
        connection.execute(
            text("""
            CREATE FUNCTION reject_saved_plan() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.saved_plan IS NOT NULL THEN
                    RAISE EXCEPTION 'injected plan failure';
                END IF;
                RETURN NEW;
            END $$
        """)
        )
        connection.execute(
            text("""
            CREATE TRIGGER reject_saved_plan BEFORE UPDATE ON trips
            FOR EACH ROW EXECUTE FUNCTION reject_saved_plan()
        """)
        )
    try:
        assert save(client, headers, trip, plan).status_code == 503
    finally:
        with postgres_database.begin() as connection:
            connection.execute(text("DROP TRIGGER reject_saved_plan ON trips"))
            connection.execute(text("DROP FUNCTION reject_saved_plan()"))
    assert client.get(f"/api/v1/trips/{trip['id']}", headers=headers).json() == trip


def test_guest_transfer_preserves_current_plan(api_client, catalogue):
    client = api_client
    headers, trip, plan = generated_trip(client, catalogue)
    assert save(client, headers, trip, plan).status_code == 200
    response = client.post(
        "/api/v1/auth/register",
        json={
            "name": "Тест",
            "email": uuid4().hex + "@example.com",
            "password": "password123",
            "guest_token": headers["Authorization"].removeprefix("Bearer "),
        },
    )
    assert response.status_code == 201, response.text
    account = {"Authorization": "Bearer " + response.json()["access_token"]}
    response = client.get(f"/api/v1/trips/{trip['id']}", headers=account)
    assert response.status_code == 200, response.text
    assert response.json()["plan_status"] == "current"
    assert response.json()["saved_plan"]["result"] == plan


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


def test_migration_preserves_existing_trips(postgres_database, catalogue):
    # Downgrade drops only the fields introduced by this migration.
    owner, trip_id = uuid4(), uuid4()
    with postgres_database.begin() as connection:
        connection.execute(insert(users).values(id=owner))
        connection.execute(
            insert(trips).values(
                id=trip_id,
                owner_id=owner,
                city_id=catalogue,
                title="Старая поездка",
                start_date="2026-12-10",
                end_date="2026-12-11",
            )
        )
    migrate(postgres_database, "downgrade", "e4f5a6b7c8d9")
    migrate(postgres_database, "upgrade", "head")
    migrate(postgres_database, "check")
    with postgres_database.connect() as connection:
        trip = (
            connection.execute(select(trips).where(trips.c.id == trip_id))
            .mappings()
            .one()
        )
        assert trip["title"] == "Старая поездка" and trip["revision"] == 1
        assert trip["preferences"] is None and trip["saved_plan"] is None
        assert trip["plan_stale"] is False
        assert (
            connection.scalar(
                select(trip_stops.c.id).where(trip_stops.c.trip_id == trip_id)
            )
            is None
        )


def test_custom_pinned_stop_round_trip(api_client, catalogue):
    client = api_client
    headers, trip, _ = generated_trip(client, catalogue)
    custom_id = str(uuid4())
    url = f"/api/v1/trips/{trip['id']}"
    response = client.put(
        url + "/itinerary",
        headers=headers,
        json={
            "expected_revision": trip["revision"],
            "days": [
                {
                    "day_number": 1,
                    "stops": [
                        {
                            "id": custom_id,
                            "name": "Точка встречи",
                            "latitude": 55.75,
                            "longitude": 37.61,
                            "duration_minutes": 20,
                            "pinned": True,
                            "notes": "Личная заметка",
                            "description": "История места",
                            "recommendations": "Удобный подход",
                        }
                    ],
                }
            ],
        },
    )
    assert response.status_code == 200, response.text
    trip = response.json()
    response = client.post(
        url + "/itinerary/rebuild",
        headers=headers,
        json={
            "expected_revision": trip["revision"],
        },
    )
    assert response.status_code == 200, response.text
    response = save(client, headers, trip, response.json())
    assert response.status_code == 200, response.text
    result = response.json()
    custom = next(
        s for day in result["days"] for s in day["stops"] if s["id"] == custom_id
    )
    assert custom["place_id"] is None and custom["name"] == "Точка встречи"
    assert custom["notes"] == "Личная заметка" and custom["pinned"]
    assert custom["description"] == "История места"
    assert custom["recommendations"] == "Удобный подход"
    assert result["plan_status"] == "current"


def test_city_change_marks_an_empty_saved_plan_stale(
    api_client, catalogue, postgres_database
):
    client = api_client
    headers, trip, _ = generated_trip(client, catalogue)
    response = client.post(
        "/api/v1/route-plans",
        headers=headers,
        json={
            "city_id": catalogue,
            **DATES,
            "preferences": {"excluded_categories": ["walking"]},
        },
    )
    assert response.status_code == 200, response.text
    plan = response.json()
    assert all(not day["stops"] for day in plan["days"])
    response = save(client, headers, trip, plan)
    assert response.status_code == 200, response.text
    saved = response.json()
    other = "test-city-" + uuid4().hex
    with postgres_database.begin() as connection:
        connection.execute(
            insert(cities).values(
                id=other,
                name="Другой город",
                timezone="Asia/Yekaterinburg",
                payload={},
            )
        )
    response = client.patch(
        f"/api/v1/trips/{trip['id']}",
        headers=headers,
        json={
            "expected_revision": saved["revision"],
            "city_id": other,
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["plan_status"] == "stale"
    assert response.json()["saved_plan"]["result"] == plan
