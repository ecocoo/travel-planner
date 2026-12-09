"""Guide profiles, public fields and concurrent owner edits."""

import threading
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import pytest
from sqlalchemy import delete, insert, select, text

from backend.app.infrastructure.db.models.tables import (
    categories,
    cities,
    guide_profile_categories,
    guide_profile_cities,
    guide_profiles,
    users,
)

pytestmark = pytest.mark.integration
BASE = "/api/v1/guides"


@pytest.fixture(scope="module", autouse=True)
def catalogue(postgres_database):
    with postgres_database.begin() as connection:
        connection.execute(
            insert(cities),
            [
                {
                    "id": "kazan",
                    "name": "Казань",
                    "timezone": "Europe/Moscow",
                    "payload": {},
                },
                {
                    "id": "moscow",
                    "name": "Москва",
                    "timezone": "Europe/Moscow",
                    "payload": {},
                },
            ],
        )
        connection.execute(
            insert(categories),
            [
                {"id": "architecture", "name": "Архитектура"},
                {"id": "history", "name": "История"},
            ],
        )


def account(client, role="guide"):
    response = client.post(
        "/api/v1/auth/register",
        json={
            "name": "Гид",
            "email": f"{uuid4().hex}@example.com",
            "password": "guide-password",
            "role": role,
        },
    )
    assert response.status_code == 201, response.text
    result = response.json()
    return result["user"]["id"], {"Authorization": "Bearer " + result["access_token"]}


def profile(revision=0, **changes):
    values = {
        "expected_revision": revision,
        "description": "Покажу архитектуру города",
        "photo_url": "https://example.com/guide.jpg",
        "city_ids": ["moscow", "kazan"],
        "category_ids": ["history", "architecture"],
        "telegram_username": "@city_guide",
        "phone": "+7 (999) 123-45-67",
    }
    return {**values, **changes}


def test_profile_create_read_replace_and_clear_contacts(api_client):
    user_id, auth = account(api_client)
    assert api_client.get(BASE + "/me", headers=auth).status_code == 404
    assert api_client.get(BASE + "/" + user_id).status_code == 404
    response = api_client.put(BASE + "/me", headers=auth, json=profile())
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "no-store"
    saved = response.json()
    assert saved["user_id"] == user_id
    assert saved["name"] == "Гид"
    assert saved["revision"] == 1
    assert saved["phone"] == "+79991234567"
    assert saved["telegram_username"] == "city_guide"
    assert saved["city_ids"] == ["kazan", "moscow"]
    assert saved["category_ids"] == ["architecture", "history"]
    assert api_client.get(BASE + "/me", headers=auth).json() == saved
    public = api_client.get(BASE + "/" + user_id)
    assert public.status_code == 200
    assert public.json() == saved
    assert all(
        key not in public.json()
        for key in ["email", "password_hash", "access_token", "session_id"]
    )
    cleared = api_client.put(BASE + "/me", headers=auth, json={"expected_revision": 1})
    assert cleared.status_code == 200, cleared.text
    updated = cleared.json()
    assert updated["revision"] == 2
    assert updated["created_at"] == saved["created_at"]
    assert updated["updated_at"] >= saved["updated_at"]
    assert updated["description"] == ""
    assert updated["city_ids"] == updated["category_ids"] == []
    assert (
        updated["photo_url"] is updated["phone"] is updated["telegram_username"] is None
    )
    assert api_client.get(BASE + "/" + user_id).json() == updated


def test_profile_requires_guide_account_and_keeps_existing_trip(api_client):
    user_id, auth = account(api_client, "traveler")
    guest = api_client.post("/api/v1/guest-sessions").json()["access_token"]
    for credentials, expected in [
        ({}, 401),
        ({"Authorization": "Bearer " + guest}, 401),
        (auth, 403),
    ]:
        assert api_client.get(BASE + "/me", headers=credentials).status_code == expected
        assert (
            api_client.put(
                BASE + "/me", headers=credentials, json=profile()
            ).status_code
            == expected
        )
    trip = api_client.post(
        "/api/v1/trips",
        headers=auth,
        json={
            "title": "Моя поездка",
            "city_id": "kazan",
            "start_date": "2026-12-01",
            "end_date": "2026-12-02",
        },
    )
    assert trip.status_code == 201
    assert api_client.get(BASE + "/" + user_id).status_code == 404
    upgraded = api_client.post("/api/v1/auth/me/guide", headers=auth)
    assert upgraded.status_code == 200
    assert upgraded.json()["id"] == user_id
    assert api_client.put(BASE + "/me", headers=auth, json=profile()).status_code == 200
    assert (
        api_client.get("/api/v1/trips/" + trip.json()["id"], headers=auth).json()
        == trip.json()
    )
    assert api_client.get(BASE + "/" + str(uuid4())).status_code == 404


def test_profile_ownership_and_session_revocation(api_client):
    first_id, first_auth = account(api_client)
    second_id, second_auth = account(api_client)
    first = api_client.put(BASE + "/me", headers=first_auth, json=profile()).json()
    second = api_client.put(
        BASE + "/me", headers=second_auth, json=profile(description="Другой гид")
    ).json()
    assert second["user_id"] == second_id
    assert api_client.get(BASE + "/me", headers=first_auth).json() == first
    assert (
        api_client.put(
            BASE + "/me", headers=second_auth, json=profile(1, user_id=first_id)
        ).status_code
        == 422
    )
    assert api_client.get(BASE + "/" + first_id).json() == first
    assert api_client.post("/api/v1/auth/logout", headers=first_auth).status_code == 204
    assert api_client.get(BASE + "/me", headers=first_auth).status_code == 401
    assert (
        api_client.put(BASE + "/me", headers=first_auth, json=profile(1)).status_code
        == 401
    )
    assert api_client.get(BASE + "/" + first_id).json() == first


@pytest.mark.parametrize(
    "changes",
    [
        {"description": "x" * 2001},
        {"description": None},
        {"phone": "89991234567"},
        {"phone": "+123"},
        {"telegram_username": "https://t.me/city_guide"},
        {"telegram_username": "name/../other"},
        {"photo_url": "javascript:alert(1)"},
        {"city_ids": ["kazan", "kazan"]},
        {"category_ids": ["history", "history"]},
        {"city_ids": ["missing"]},
        {"category_ids": ["missing"]},
        {"expected_revision": -1},
        {"owner_id": str(uuid4())},
    ],
)
def test_invalid_profile_does_not_change_saved_data(api_client, changes):
    user_id, auth = account(api_client)
    before = api_client.put(BASE + "/me", headers=auth, json=profile()).json()
    result = api_client.put(BASE + "/me", headers=auth, json=profile(1, **changes))
    assert result.status_code == 422, result.text
    assert api_client.get(BASE + "/" + user_id).json() == before


def test_stale_revision_and_repeat_creation_are_conflicts(api_client):
    user_id, auth = account(api_client)
    assert (
        api_client.put(BASE + "/me", headers=auth, json=profile(1)).status_code == 409
    )
    first = api_client.put(BASE + "/me", headers=auth, json=profile()).json()
    for revision in [0, 2, 10]:
        result = api_client.put(BASE + "/me", headers=auth, json=profile(revision))
        assert result.status_code == 409
        assert api_client.get(BASE + "/" + user_id).json() == first
    assert (
        api_client.put(BASE + "/me", headers=auth, json=profile(1)).status_code == 200
    )
    assert (
        api_client.put(BASE + "/me", headers=auth, json=profile(1)).status_code == 409
    )


@pytest.mark.parametrize("revision", [0, 1])
def test_simultaneous_saves_keep_one_complete_profile(api_client, revision):
    user_id, auth = account(api_client)
    if revision:
        assert (
            api_client.put(BASE + "/me", headers=auth, json=profile()).status_code
            == 200
        )
    barrier = threading.Barrier(2)

    def save(city):
        barrier.wait(timeout=5)
        return api_client.put(
            BASE + "/me",
            headers=auth,
            json=profile(
                revision,
                description=city,
                city_ids=[city],
                category_ids=["history"] if city == "kazan" else ["architecture"],
            ),
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(save, ["kazan", "moscow"]))
    assert sorted(response.status_code for response in results) == [200, 409]
    winner = next(
        response.json() for response in results if response.status_code == 200
    )
    assert winner["revision"] == revision + 1
    assert winner["city_ids"] == [winner["description"]]
    assert api_client.get(BASE + "/" + user_id).json() == winner


def test_profile_and_links_roll_back_on_database_failure(api_client, postgres_database):
    user_id, auth = account(api_client)
    before = api_client.put(BASE + "/me", headers=auth, json=profile()).json()
    with postgres_database.begin() as connection:
        connection.execute(
            text(
                "ALTER TABLE guide_profile_categories "
                "ADD CONSTRAINT test_guide_failure "
                f"CHECK (user_id != '{UUID(user_id)}' OR category_id != 'history')"
                " NOT VALID"
            )
        )
    try:
        result = api_client.put(
            BASE + "/me",
            headers=auth,
            json=profile(1, description="Изменено", city_ids=["kazan"]),
        )
        assert result.status_code == 503, result.text
        assert api_client.get(BASE + "/" + user_id).json() == before
    finally:
        with postgres_database.begin() as connection:
            connection.execute(
                text(
                    "ALTER TABLE guide_profile_categories "
                    "DROP CONSTRAINT test_guide_failure"
                )
            )


def test_profile_links_are_removed_with_account(api_client, postgres_database):
    user_id, auth = account(api_client)
    assert api_client.put(BASE + "/me", headers=auth, json=profile()).status_code == 200
    with postgres_database.begin() as connection:
        connection.execute(delete(users).where(users.c.id == UUID(user_id)))
        for table in [guide_profiles, guide_profile_cities, guide_profile_categories]:
            assert (
                connection.scalar(
                    select(table.c.user_id).where(table.c.user_id == UUID(user_id))
                )
                is None
            )
    assert api_client.get(BASE + "/" + user_id).status_code == 404
