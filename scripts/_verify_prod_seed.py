"""Verify master catalog seed on iBistro (no mock tenant)."""
from __future__ import annotations

import asyncio

from sqlmodel import func, select

from app.core.config import settings
from app.core.db import async_session_maker
from app.models import ServiceCategory, Tenant


async def main() -> None:
    print("MOCK_MODE", settings.MOCK_MODE)
    async with async_session_maker() as session:
        cat_count = (
            await session.exec(select(func.count()).select_from(ServiceCategory))
        ).one()
        tenants = (
            await session.exec(
                select(Tenant.nuna_org_id, Tenant.business_name, Tenant.slug)
            )
        ).all()
        print("service_category_count", cat_count)
        for org_id, name, slug in tenants:
            print(f"tenant|{org_id}|{name}|{slug}")
        org_ids = {str(t[0]) for t in tenants}
        if "mock-org" in org_ids:
            raise SystemExit("FAIL: mock-org tenant present")
        if "master-catalog" not in org_ids:
            raise SystemExit("FAIL: master-catalog tenant missing")
        if int(cat_count) <= 0:
            raise SystemExit("FAIL: no service categories")
        print("OK")


if __name__ == "__main__":
    asyncio.run(main())
