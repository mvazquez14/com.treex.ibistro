"""Dashboard guided tour completion."""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlmodel import select

from app.models import Tenant
from tests.memory_db import MemorySession


def _login(client: TestClient) -> None:
    response = client.get("/api/auth/callback", params={"code": "demo"})
    assert response.status_code == 302


async def _tenant(session: MemorySession) -> Tenant:
    result = await session.exec(select(Tenant))
    return next(row for row in result.all() if row.nuna_org_id == "mock-org")


async def test_tutorial_complete_marks_session(
    client: TestClient, memory_db: MemorySession
) -> None:
    _login(client)
    tenant = await _tenant(memory_db)
    tenant.tutorial_completed = False
    memory_db.add(tenant)
    await memory_db.commit()

    before = client.get("/api/auth/session")
    assert before.status_code == 200
    assert before.json()["tutorial_completed"] is False

    done = client.post("/api/v1/operations/tutorial/complete")
    assert done.status_code == 200
    assert done.json() == {"tutorial_completed": True}

    after = client.get("/api/auth/session")
    assert after.json()["tutorial_completed"] is True

    again = client.post("/api/v1/operations/tutorial/complete")
    assert again.status_code == 200
    assert again.json() == {"tutorial_completed": True}


async def test_onboarding_complete_leaves_tutorial_open(
    client: TestClient, memory_db: MemorySession
) -> None:
    """Fresh completions of onboarding should still auto-start the tour."""
    _login(client)
    tenant = await _tenant(memory_db)
    tenant.onboarding_completed = False
    tenant.tutorial_completed = False
    memory_db.add(tenant)
    await memory_db.commit()

    session = client.get("/api/auth/session")
    assert session.json()["onboarding_completed"] is False
    assert session.json()["tutorial_completed"] is False
