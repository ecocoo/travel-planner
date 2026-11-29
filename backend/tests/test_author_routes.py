"""Private author drafts and atomic editing of mixed catalogue/custom stops."""

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, insert, select, text

from backend.app.infrastructure.db.models.tables import (
    author_route_categories,
    author_route_stops,
    categories,
    cities,
    places,
)

pytestmark = pytest.mark.integration
BASE = "/api/v1/author-routes"


@pytest.fixture(scope="module")
def catalogue(postgres_database):
    root = Path(__file__).resolve().parents[2] / "data/knowledge"
    city_records = json.loads((root / "cities.json").read_text())[:2]
    city_ids = [city["id"] for city in city_records]
    all_places = json.loads((root / "places.json").read_text())
    selected = [
        next(
            p
            for p in all_places
            if p["city_id"] == city_id and p["parent_place_id"] is None
        )
        for city_id in city_ids
    ]
    with postgres_database.begin() as connection:
        connection.execute(
            insert(cities),
            [
                {
                    "id": c["id"],
                    "name": c["name"],
                    "timezone": c["timezone"],
                    "payload": c,
                }
                for c in city_records
            ],
        )
        connection.execute(
            insert(categories).values(id="architecture", name="Архитектура")
        )
        connection.execute(
            insert(places),
            [
                {
                    "id": p["id"],
                    "city_id": p["city_id"],
                    "name": p["name"],
                    "entity_type": p["entity_type"],
                    "record_status": p["record_status"],
                    "route_ready": p["route_ready"],
                    "payload": p,
                }
                for p in selected
            ],
        )
    return city_ids, [p["id"] for p in selected]


def auth(client, role="guide"):
    result = client.post(
        "/api/v1/auth/register",
        json={
            "name": "Автор",
            "email": f"{uuid4().hex}@example.com",
            "password": "author-password",
            "role": role,
        },
    )
    assert result.status_code == 201, result.text
    return {"Authorization": "Bearer " + result.json()["access_token"]}


def payload(catalogue, **changes):
    return {
        "title": "Прогулка",
        "city_id": catalogue[0][0],
        "category_ids": ["architecture"],
        **changes,
    }


def create(client, headers, catalogue, **changes):
    response = client.post(BASE, headers=headers, json=payload(catalogue, **changes))
    assert response.status_code == 201, response.text
    assert response.headers["Cache-Control"] == "no-store"
    return response.json()


def test_empty_draft_and_metadata_updates(api_client, catalogue):
    headers = auth(api_client)
    draft = create(api_client, headers, catalogue)
    assert draft["status"] == "draft"
    assert draft["revision"] == 1
    assert draft["days"] == [{"day_number": 1, "stops": []}]
    path = BASE + "/" + draft["id"]
    saved = api_client.patch(
        path,
        headers=headers,
        json={
            "expected_revision": 1,
            "description": "История города",
            "cover_url": "https://example.com/cover.jpg",
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["revision"] == 2
    assert saved.json()["title"] == draft["title"]
    assert saved.json()["category_ids"] == ["architecture"]
    cleared = api_client.patch(
        path,
        headers=headers,
        json={"expected_revision": 2, "category_ids": [], "cover_url": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["category_ids"] == []
    assert cleared.json()["cover_url"] is None
    assert api_client.get(path, headers=headers).json() == cleared.json()
    page = api_client.get(BASE, headers=headers, params={"limit": 1}).json()
    assert page["total"] == 1 and len(page["items"]) == 1
    assert page["items"][0]["id"] == draft["id"]
    assert (
        api_client.get(BASE, headers=headers, params={"offset": 1}).json()["items"]
        == []
    )


def test_mixed_points_reorder_move_and_empty_days(api_client, catalogue):
    headers = auth(api_client)
    custom_id = str(uuid4())
    draft = create(
        api_client,
        headers,
        catalogue,
        days_count=3,
        days=[
            {
                "day_number": 2,
                "stops": [
                    {
                        "place_id": catalogue[1][0],
                        "description": "История здания",
                        "duration_minutes": 40,
                    },
                    {
                        "id": custom_id,
                        "name": "Моя точка",
                        "latitude": 0,
                        "longitude": 0,
                        "recommendations": "Встретиться здесь",
                        "visit_mode": "outdoor",
                    },
                ],
            }
        ],
    )
    stops = draft["days"][1]["stops"]
    assert stops[0]["place"]["id"] == catalogue[1][0]
    assert stops[1]["place"] is None and stops[1]["id"] == custom_id
    path = BASE + "/" + draft["id"]
    saved = api_client.put(
        path + "/itinerary",
        headers=headers,
        json={
            "expected_revision": 1,
            "days_count": 4,
            "days": [
                {
                    "day_number": 4,
                    "stops": [
                        {
                            "id": custom_id,
                            "name": "Новая точка",
                            "latitude": 55.7,
                            "longitude": 37.6,
                        },
                        {"id": stops[0]["id"], "place_id": catalogue[1][0]},
                    ],
                }
            ],
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["revision"] == 2 and saved.json()["days_count"] == 4
    assert saved.json()["days"][1]["stops"] == []
    assert [stop["position"] for stop in saved.json()["days"][3]["stops"]] == [1, 2]
    assert saved.json()["days"][3]["stops"][0]["id"] == custom_id
    assert api_client.get(path, headers=headers).json() == saved.json()
    empty = api_client.put(
        path + "/itinerary",
        headers=headers,
        json={"expected_revision": 2, "days_count": 1, "days": []},
    )
    assert empty.status_code == 200
    assert empty.json()["days"] == [{"day_number": 1, "stops": []}]


def test_access_and_private_drafts(api_client, catalogue):
    owner = auth(api_client)
    stranger = auth(api_client)
    draft = create(api_client, owner, catalogue)
    path = BASE + "/" + draft["id"]
    assert api_client.get(BASE, headers=stranger).json()["total"] == 0
    for method, suffix, body in [
        ("GET", "", None),
        ("PATCH", "", {"expected_revision": 1, "title": "Чужое"}),
        ("PUT", "/itinerary", {"expected_revision": 1, "days_count": 1, "days": []}),
        ("DELETE", "?expected_revision=1", None),
    ]:
        assert (
            api_client.request(
                method, path + suffix, headers=stranger, json=body
            ).status_code
            == 404
        )
    for headers, code in [({}, 401), (auth(api_client, "traveler"), 403)]:
        assert api_client.get(path, headers=headers).status_code == code
        assert (
            api_client.post(BASE, headers=headers, json=payload(catalogue)).status_code
            == code
        )
    assert api_client.get("/api/v1/route-templates/" + draft["id"]).status_code == 404
    assert api_client.get(path, headers=owner).json() == draft


@pytest.mark.parametrize(
    "changes",
    [
        {"title": " "},
        {"city_id": "missing"},
        {"category_ids": ["missing"]},
        {"category_ids": ["architecture", "architecture"]},
        {"status": "published"},
        {"owner_id": str(uuid4())},
        {"cover_url": "javascript:alert(1)"},
        {"days": [{"day_number": 2}]},
        {"days": [{"day_number": 1}, {"day_number": 1}]},
        {"days": [{"day_number": 1, "stops": [{"name": "Без координат"}]}]},
        {
            "days": [
                {
                    "day_number": 1,
                    "stops": [{"name": "Точка", "latitude": 91, "longitude": 1}],
                }
            ]
        },
    ],
)
def test_invalid_creation_is_atomic(api_client, postgres_database, catalogue, changes):
    headers = auth(api_client)
    before = api_client.get(BASE, headers=headers).json()
    response = api_client.post(
        BASE, headers=headers, json=payload(catalogue, **changes)
    )
    assert response.status_code == 422, response.text
    assert api_client.get(BASE, headers=headers).json() == before


def test_place_validation_and_foreign_stop_ids(api_client, catalogue):
    headers = auth(api_client)
    draft = create(
        api_client,
        headers,
        catalogue,
        days=[{"day_number": 1, "stops": [{"place_id": catalogue[1][0]}]}],
    )
    path = BASE + "/" + draft["id"]
    for stop in [
        {"place_id": catalogue[1][1]},
        {"place_id": "missing"},
        {"place_id": catalogue[1][0], "name": "Подмена"},
    ]:
        response = api_client.put(
            path + "/itinerary",
            headers=headers,
            json={"expected_revision": 1, "days": [{"day_number": 1, "stops": [stop]}]},
        )
        assert response.status_code == 422, response.text
        assert api_client.get(path, headers=headers).json() == draft
    another = create(api_client, headers, catalogue)
    response = api_client.put(
        BASE + "/" + another["id"] + "/itinerary",
        headers=headers,
        json={
            "expected_revision": 1,
            "days": [
                {
                    "day_number": 1,
                    "stops": [
                        {
                            "id": draft["days"][0]["stops"][0]["id"],
                            "place_id": catalogue[1][0],
                        }
                    ],
                }
            ],
        },
    )
    assert response.status_code == 409
    assert (
        api_client.patch(
            path,
            headers=headers,
            json={"expected_revision": 1, "city_id": catalogue[0][1]},
        ).status_code
        == 409
    )
    assert api_client.get(path, headers=headers).json() == draft


def test_revision_concurrency_and_delete_cascade(
    api_client, postgres_database, catalogue
):
    headers = auth(api_client)
    draft = create(
        api_client,
        headers,
        catalogue,
        days=[
            {
                "day_number": 1,
                "stops": [{"name": "Точка", "latitude": 55, "longitude": 37}],
            }
        ],
    )
    path = BASE + "/" + draft["id"]
    barrier = threading.Barrier(2)

    def update(title):
        barrier.wait(timeout=5)
        return api_client.patch(
            path, headers=headers, json={"expected_revision": 1, "title": title}
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(executor.map(update, ["Первый", "Второй"]))
    assert sorted(r.status_code for r in responses) == [200, 409]
    winner = next(r.json() for r in responses if r.status_code == 200)
    assert api_client.get(path, headers=headers).json() == winner
    assert (
        api_client.delete(
            path, headers=headers, params={"expected_revision": 1}
        ).status_code
        == 409
    )
    assert (
        api_client.delete(
            path, headers=headers, params={"expected_revision": 2}
        ).status_code
        == 204
    )
    assert api_client.get(path, headers=headers).status_code == 404
    with postgres_database.connect() as connection:
        for table in [author_route_categories, author_route_stops]:
            assert (
                connection.scalar(
                    select(func.count())
                    .select_from(table)
                    .where(table.c.route_id == UUID(draft["id"]))
                )
                == 0
            )


def test_database_failure_rolls_back_create_and_itinerary(
    api_client, postgres_database, catalogue
):
    headers = auth(api_client)
    draft = create(
        api_client,
        headers,
        catalogue,
        days=[{"day_number": 1, "stops": [{"place_id": catalogue[1][0]}]}],
    )
    path = BASE + "/" + draft["id"]
    with postgres_database.begin() as connection:
        connection.execute(
            text(
                "ALTER TABLE author_route_stops ADD CONSTRAINT test_draft_failure "
                "CHECK (description <> '__fail__')"
            )
        )
    try:
        days = [
            {
                "day_number": 1,
                "stops": [
                    {
                        "name": "Точка",
                        "latitude": 55,
                        "longitude": 37,
                        "description": "__fail__",
                    }
                ],
            }
        ]
        response = api_client.put(
            path + "/itinerary",
            headers=headers,
            json={"expected_revision": 1, "days": days},
        )
        assert response.status_code == 503
        assert api_client.get(path, headers=headers).json() == draft
        response = api_client.post(
            BASE, headers=headers, json=payload(catalogue, days=days)
        )
        assert response.status_code == 503
        assert api_client.get(BASE, headers=headers).json()["total"] == 1
    finally:
        with postgres_database.begin() as connection:
            connection.execute(
                text(
                    "ALTER TABLE author_route_stops DROP CONSTRAINT test_draft_failure"
                )
            )
