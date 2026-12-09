"""Publish, copy, edit and withdraw mixed author programmes through the API."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, insert, select, text, update

from backend.app.infrastructure.db.models.tables import (
    author_route_publications,
    categories,
    cities,
    places,
)

pytestmark = pytest.mark.integration
AUTHOR = "/api/v1/author-routes"
PUBLIC = "/api/v1/published-routes"


@pytest.fixture(scope="module")
def catalogue(postgres_database):
    root = Path(__file__).resolve().parents[2] / "data/knowledge"
    city = json.loads((root / "cities.json").read_text())[0]
    place = next(
        p
        for p in json.loads((root / "places.json").read_text())
        if p["city_id"] == city["id"] and p["parent_place_id"] is None
    )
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
            insert(categories).values(id="architecture", name="Архитектура")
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
    return city["id"], place["id"]


def account(client, role="guide"):
    result = client.post(
        "/api/v1/auth/register",
        json={
            "name": "Гид",
            "email": f"{uuid4().hex}@example.com",
            "password": "publication-password",
            "role": role,
        },
    )
    assert result.status_code == 201, result.text
    data = result.json()
    return {"Authorization": "Bearer " + data["access_token"]}, data["user"]["id"]


def draft(client, auth, catalogue, **changes):
    body = {
        "title": "Авторская прогулка",
        "city_id": catalogue[0],
        "description": "Программа гида",
        "category_ids": ["architecture"],
        "days_count": 2,
        "days": [
            {
                "day_number": 1,
                "stops": [
                    {
                        "place_id": catalogue[1],
                        "description": "История здания",
                        "recommendations": "Совет автора",
                        "duration_minutes": 30,
                        "visit_mode": "exterior",
                    },
                    {
                        "name": "Авторская точка",
                        "latitude": 55.7,
                        "longitude": 37.6,
                        "description": "Авторская история",
                        "recommendations": "Место встречи",
                        "duration_minutes": 15,
                        "visit_mode": "outdoor",
                    },
                ],
            }
        ],
        **changes,
    }
    result = client.post(AUTHOR, headers=auth, json=body)
    assert result.status_code == 201, result.text
    return result.json()


def publish(client, auth, route_id, revision):
    return client.post(
        f"{AUTHOR}/{route_id}/publish",
        headers=auth,
        json={"expected_revision": revision},
    )


def copy(client, auth, route_id, version=1, **changes):
    return client.post(
        f"{PUBLIC}/{route_id}/copy",
        headers=auth,
        json={"version": version, "start_date": "2026-12-07", **changes},
    )


def test_full_journey_snapshot_versions_withdrawal_and_deletion(api_client, catalogue):
    author, author_id = account(api_client)
    visitor, _ = account(api_client, "traveler")
    created = draft(api_client, author, catalogue)
    route_id = created["id"]
    assert api_client.get(f"{PUBLIC}/{route_id}").status_code == 404
    published = publish(api_client, author, route_id, 1)
    assert published.status_code == 200, published.text
    result = published.json()
    assert result["route"]["revision"] == result["route"]["published_revision"] == 2
    public = result["publication"]
    assert public["version"] == 1 and public["author_id"] == author_id
    assert api_client.get(f"{PUBLIC}/{route_id}").json() == public
    assert not any(
        key in public for key in ["email", "password_hash", "published_revision"]
    )
    assert publish(api_client, author, route_id, 2).json()["publication"] == public
    changed = api_client.patch(
        f"{AUTHOR}/{route_id}",
        headers=author,
        json={
            "expected_revision": 2,
            "title": "Новое название",
            "description": "Новая программа",
        },
    )
    assert changed.status_code == 200
    assert changed.json()["revision"] == 3
    assert api_client.get(f"{PUBLIC}/{route_id}").json() == public
    copied = copy(api_client, visitor, route_id)
    assert copied.status_code == 201, copied.text
    trip = copied.json()
    assert trip["title"] == public["title"]
    assert trip["end_date"] == "2026-12-08" and len(trip["days"]) == 2
    assert trip["source_template"] is None
    assert trip["source_author_route"]["author_id"] == author_id
    assert trip["source_author_route"]["version"] == 1
    stops = trip["days"][0]["stops"]
    assert stops[0]["description"] == "История здания"
    assert stops[0]["place"]["id"] == catalogue[1]
    assert stops[1]["place"] is None and stops[1]["name"] == "Авторская точка"
    assert stops[1]["recommendations"] == "Место встречи"
    assert {s["id"] for s in stops}.isdisjoint(
        {s["id"] for s in public["days"][0]["stops"]}
    )
    trip_path = "/api/v1/trips/" + trip["id"]
    renamed = api_client.patch(
        trip_path,
        headers=visitor,
        json={"expected_revision": 1, "title": "Моя прогулка"},
    )
    assert renamed.status_code == 200
    second = publish(api_client, author, route_id, 3)
    assert second.status_code == 200
    assert second.json()["publication"]["version"] == 2
    assert second.json()["route"]["revision"] == 4
    assert copy(api_client, visitor, route_id, version=1).status_code == 409
    assert copy(api_client, visitor, route_id, version=2).status_code == 201
    withdrawn = api_client.post(
        f"{AUTHOR}/{route_id}/unpublish", headers=author, json={"expected_revision": 4}
    )
    assert withdrawn.status_code == 200 and withdrawn.json()["revision"] == 5
    assert api_client.get(f"{PUBLIC}/{route_id}").status_code == 404
    assert copy(api_client, visitor, route_id, version=2).status_code == 404
    assert api_client.get(trip_path, headers=visitor).json() == renamed.json()
    third = publish(api_client, author, route_id, 5)
    assert third.status_code == 200 and third.json()["publication"]["version"] == 3
    assert (
        api_client.delete(
            f"{AUTHOR}/{route_id}", headers=author, params={"expected_revision": 6}
        ).status_code
        == 204
    )
    assert api_client.get(f"{PUBLIC}/{route_id}").status_code == 404
    assert api_client.get(trip_path, headers=visitor).json() == renamed.json()


def test_public_filters_use_published_snapshot(api_client, catalogue):
    owner, owner_id = account(api_client)
    created = draft(api_client, owner, catalogue)
    route_id = created["id"]
    assert publish(api_client, owner, route_id, 1).status_code == 200
    params = {
        "author_id": owner_id,
        "city_id": catalogue[0],
        "category_id": "architecture",
        "limit": 1,
    }
    response = api_client.get(PUBLIC, params=params)
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["id"] == route_id
    assert api_client.get(PUBLIC, params={**params, "offset": 1}).json()["items"] == []
    assert (
        api_client.get(PUBLIC, params={**params, "city_id": "missing"}).json()["total"]
        == 0
    )
    assert (
        api_client.patch(
            f"{AUTHOR}/{route_id}",
            headers=owner,
            json={"expected_revision": 2, "category_ids": []},
        ).status_code
        == 200
    )
    assert api_client.get(PUBLIC, params=params).json()["total"] == 1


@pytest.mark.parametrize("changes", [{"description": ""}, {"days": []}])
def test_publication_requires_description_and_stops(api_client, catalogue, changes):
    owner, _ = account(api_client)
    created = draft(api_client, owner, catalogue, **changes)
    response = publish(api_client, owner, created["id"], 1)
    assert response.status_code == 422
    assert api_client.get(f"{PUBLIC}/{created['id']}").status_code == 404
    assert api_client.get(f"{AUTHOR}/{created['id']}", headers=owner).json() == created


def test_publication_permissions_stale_requests_and_dates(api_client, catalogue):
    owner, _ = account(api_client)
    stranger, _ = account(api_client)
    visitor, _ = account(api_client, "traveler")
    created = draft(api_client, owner, catalogue)
    route_id = created["id"]
    assert publish(api_client, stranger, route_id, 1).status_code == 404
    assert publish(api_client, visitor, route_id, 1).status_code == 403
    assert publish(api_client, {}, route_id, 1).status_code == 401
    assert publish(api_client, owner, route_id, 9).status_code == 409
    assert publish(api_client, owner, route_id, 1).status_code == 200
    assert publish(api_client, owner, route_id, 1).status_code == 409
    assert copy(api_client, {}, route_id).status_code == 401
    assert copy(api_client, visitor, route_id, end_date="2026-12-07").status_code == 422
    assert (
        copy(api_client, visitor, route_id, start_date="9999-12-31").status_code == 422
    )
    assert api_client.get("/api/v1/trips", headers=visitor).json()["total"] == 0
    guest_token = api_client.post("/api/v1/guest-sessions").json()["access_token"]
    assert (
        copy(
            api_client, {"Authorization": "Bearer " + guest_token}, route_id
        ).status_code
        == 201
    )


def test_custom_trip_edits_pins_rebuild_and_date_checks(api_client, catalogue):
    owner, _ = account(api_client)
    visitor, _ = account(api_client, "traveler")
    created = draft(api_client, owner, catalogue)
    assert publish(api_client, owner, created["id"], 1).status_code == 200
    trip = copy(api_client, visitor, created["id"]).json()
    path = "/api/v1/trips/" + trip["id"]
    custom = trip["days"][0]["stops"][1]
    # Omitted author text is retained for older clients editing the same stop.
    saved = api_client.put(
        path + "/itinerary",
        headers=visitor,
        json={
            "expected_revision": 1,
            "days": [
                {
                    "day_number": 2,
                    "stops": [
                        {
                            "id": custom["id"],
                            "name": "Моя точка",
                            "latitude": custom["latitude"],
                            "longitude": custom["longitude"],
                            "pinned": True,
                            "notes": "Моя заметка",
                            "duration_minutes": 15,
                        }
                    ],
                }
            ],
        },
    )
    assert saved.status_code == 200, saved.text
    stop = saved.json()["days"][1]["stops"][0]
    assert (
        stop["description"] == custom["description"]
        and stop["recommendations"] == custom["recommendations"]
    )
    assert (
        api_client.patch(
            path,
            headers=visitor,
            json={"expected_revision": 2, "end_date": "2026-12-07"},
        ).status_code
        == 409
    )
    plan = api_client.post(
        path + "/itinerary/rebuild", headers=visitor, json={"expected_revision": 2}
    )
    assert plan.status_code == 200, plan.text
    planned = next(
        s
        for day in plan.json()["days"]
        for s in day["stops"]
        if s["id"] == custom["id"]
    )
    assert planned["place_id"] is None and planned["name"] == "Моя точка"
    assert (
        planned["notes"] == "Моя заметка" and planned["latitude"] == custom["latitude"]
    )
    assert planned["description"] == custom["description"] and planned["pinned"] is True
    assert (
        api_client.delete(
            path + "/itinerary/stops/" + custom["id"],
            headers=visitor,
            params={"expected_revision": 2},
        ).status_code
        == 409
    )
    persisted = api_client.put(
        path + "/itinerary",
        headers=visitor,
        json={
            "expected_revision": 2,
            "days": [
                {
                    "day_number": 2,
                    "stops": [
                        {
                            key: planned[key]
                            for key in (
                                "id",
                                "place_id",
                                "name",
                                "latitude",
                                "longitude",
                                "duration_minutes",
                                "notes",
                                "pinned",
                                "visit_mode",
                                "description",
                                "recommendations",
                            )
                        }
                    ],
                }
            ],
        },
    )
    assert persisted.status_code == 200, persisted.text
    assert persisted.json()["days"][1]["stops"][0]["id"] == custom["id"]
    unpinned = api_client.put(
        path + "/itinerary",
        headers=visitor,
        json={
            "expected_revision": 3,
            "days": [
                {
                    "day_number": 1,
                    "stops": [
                        {
                            "id": custom["id"],
                            "name": "Точка",
                            "latitude": 0,
                            "longitude": 0,
                            "pinned": False,
                        }
                    ],
                }
            ],
        },
    )
    assert unpinned.status_code == 200
    replaced = api_client.patch(
        path + "/itinerary/stops/" + custom["id"],
        headers=visitor,
        json={"expected_revision": 4, "place_id": catalogue[1]},
    )
    assert replaced.status_code == 200, replaced.text
    assert replaced.json()["days"][0]["stops"][0]["name"] is None
    assert replaced.json()["days"][0]["stops"][0]["place"]["id"] == catalogue[1]


def test_simultaneous_publication_has_one_version(
    api_client, postgres_database, catalogue
):
    owner, _ = account(api_client)
    created = draft(api_client, owner, catalogue)
    barrier = threading.Barrier(2)

    def action(_):
        barrier.wait(timeout=5)
        return publish(api_client, owner, created["id"], 1)

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(action, range(2)))
    assert sorted(r.status_code for r in responses) == [200, 409]
    with postgres_database.connect() as connection:
        assert (
            connection.scalar(
                select(func.count())
                .select_from(author_route_publications)
                .where(author_route_publications.c.route_id == UUID(created["id"]))
            )
            == 1
        )


def test_publication_and_copy_failures_are_atomic(
    api_client, postgres_database, catalogue
):
    owner, _ = account(api_client)
    visitor, _ = account(api_client, "traveler")
    created = draft(api_client, owner, catalogue)
    route_id = UUID(created["id"])
    with postgres_database.begin() as connection:
        connection.execute(
            text(
                "ALTER TABLE author_routes ADD CONSTRAINT test_publish_failure "
                "CHECK (status <> 'published') NOT VALID"
            )
        )
    try:
        assert publish(api_client, owner, str(route_id), 1).status_code == 503
        assert api_client.get(f"{AUTHOR}/{route_id}", headers=owner).json() == created
        with postgres_database.connect() as connection:
            assert (
                connection.scalar(
                    select(func.count())
                    .select_from(author_route_publications)
                    .where(author_route_publications.c.route_id == route_id)
                )
                == 0
            )
    finally:
        with postgres_database.begin() as connection:
            connection.execute(
                text("ALTER TABLE author_routes DROP CONSTRAINT test_publish_failure")
            )
    assert publish(api_client, owner, str(route_id), 1).status_code == 200
    with postgres_database.begin() as connection:
        connection.execute(
            text(
                "ALTER TABLE trip_stops ADD CONSTRAINT test_copy_failure "
                "CHECK (name IS NULL) NOT VALID"
            )
        )
    try:
        assert copy(api_client, visitor, str(route_id)).status_code == 503
        assert api_client.get("/api/v1/trips", headers=visitor).json()["total"] == 0
    finally:
        with postgres_database.begin() as connection:
            connection.execute(
                text("ALTER TABLE trip_stops DROP CONSTRAINT test_copy_failure")
            )


def test_publication_snapshot_survives_catalogue_edits(
    api_client, postgres_database, catalogue
):
    owner, _ = account(api_client)
    created = draft(api_client, owner, catalogue)
    assert publish(api_client, owner, created["id"], 1).status_code == 200
    before = api_client.get(f"{PUBLIC}/{created['id']}").json()
    with postgres_database.begin() as connection:
        original = connection.scalar(
            select(places.c.payload).where(places.c.id == catalogue[1])
        )
        connection.execute(
            update(places)
            .where(places.c.id == catalogue[1])
            .values(payload={**original, "name": "Изменённое место"})
        )
    try:
        assert api_client.get(f"{PUBLIC}/{created['id']}").json() == before
    finally:
        with postgres_database.begin() as connection:
            connection.execute(
                update(places)
                .where(places.c.id == catalogue[1])
                .values(payload=original)
            )
