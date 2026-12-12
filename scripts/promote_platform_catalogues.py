"""Upsert service_category + platform_provider_type from a JSON dump (catalogue only).

Usage (inside backend container with DB access):

  # Export
  python scripts/promote_platform_catalogues.py --export > /tmp/ibistro_catalogues.json

  # Import (upsert by slug / code; never deletes)
  python scripts/promote_platform_catalogues.py --import /tmp/ibistro_catalogues.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlmodel import select

from app.core.db import async_session_maker
from app.models.platform import PlatformProviderType
from app.models.tenant import ServiceCategory


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


async def export_catalogues() -> dict[str, Any]:
    async with async_session_maker() as session:
        categories = list((await session.exec(select(ServiceCategory))).all())
        provider_types = list((await session.exec(select(PlatformProviderType))).all())
    return {
        "service_categories": [
            {
                "name": row.name,
                "slug": row.slug,
                "icon": row.icon,
                "provider_type": row.provider_type,
                "provider_types": list(row.provider_types or []),
                "is_active": bool(row.is_active),
            }
            for row in categories
        ],
        "platform_provider_types": [
            {
                "code": row.code,
                "label": row.label,
                "supports_recipes": bool(row.supports_recipes),
                "requires_capacity": bool(row.requires_capacity),
                "supports_security_deposit": bool(row.supports_security_deposit),
                "default_pricing_type": row.default_pricing_type,
                "nav_section_label": row.nav_section_label,
                "landing_headline": row.landing_headline,
                "guest_count_label": row.guest_count_label,
                "concierge_keywords": list(row.concierge_keywords or []),
                "is_active": bool(row.is_active),
            }
            for row in provider_types
        ],
        "exported_at": _iso(datetime.now(timezone.utc)),
    }


async def import_catalogues(payload: dict[str, Any]) -> dict[str, int]:
    cats = payload.get("service_categories") or []
    types = payload.get("platform_provider_types") or []
    cat_upserts = 0
    type_upserts = 0
    async with async_session_maker() as session:
        for item in cats:
            slug = str(item["slug"]).strip()
            if not slug:
                continue
            found = (
                await session.exec(
                    select(ServiceCategory).where(ServiceCategory.slug == slug)
                )
            ).first()
            provider_types = [
                str(code).strip()
                for code in (item.get("provider_types") or [])
                if str(code).strip()
            ]
            if found:
                found.name = str(item.get("name") or found.name)
                found.icon = str(item.get("icon") or "")
                found.provider_type = item.get("provider_type")
                found.provider_types = provider_types or ["catering"]
                found.is_active = bool(item.get("is_active", True))
                session.add(found)
            else:
                session.add(
                    ServiceCategory(
                        name=str(item["name"]),
                        slug=slug,
                        icon=str(item.get("icon") or ""),
                        provider_type=item.get("provider_type"),
                        provider_types=provider_types or ["catering"],
                        is_active=bool(item.get("is_active", True)),
                    )
                )
            cat_upserts += 1

        for item in types:
            code = str(item["code"]).strip()
            if not code:
                continue
            found = (
                await session.exec(
                    select(PlatformProviderType).where(PlatformProviderType.code == code)
                )
            ).first()
            keywords = [
                str(word).strip()
                for word in (item.get("concierge_keywords") or [])
                if str(word).strip()
            ]
            if found:
                found.label = str(item.get("label") or found.label)
                found.supports_recipes = bool(item.get("supports_recipes", False))
                found.requires_capacity = bool(item.get("requires_capacity", False))
                found.supports_security_deposit = bool(
                    item.get("supports_security_deposit", False)
                )
                found.default_pricing_type = str(
                    item.get("default_pricing_type") or found.default_pricing_type
                )
                found.nav_section_label = str(item.get("nav_section_label") or "")
                found.landing_headline = str(item.get("landing_headline") or "")
                found.guest_count_label = str(
                    item.get("guest_count_label") or found.guest_count_label
                )
                found.concierge_keywords = keywords
                found.is_active = bool(item.get("is_active", True))
                found.updated_at = datetime.now(timezone.utc)
                session.add(found)
            else:
                session.add(
                    PlatformProviderType(
                        code=code,
                        label=str(item.get("label") or code),
                        supports_recipes=bool(item.get("supports_recipes", False)),
                        requires_capacity=bool(item.get("requires_capacity", False)),
                        supports_security_deposit=bool(
                            item.get("supports_security_deposit", False)
                        ),
                        default_pricing_type=str(
                            item.get("default_pricing_type") or "PER_GUEST"
                        ),
                        nav_section_label=str(item.get("nav_section_label") or ""),
                        landing_headline=str(item.get("landing_headline") or ""),
                        guest_count_label=str(
                            item.get("guest_count_label") or "Invitados"
                        ),
                        concierge_keywords=keywords,
                        is_active=bool(item.get("is_active", True)),
                    )
                )
            type_upserts += 1
        await session.commit()
    return {"service_categories": cat_upserts, "platform_provider_types": type_upserts}


def main() -> int:
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--export", action="store_true")
    mode.add_argument("--import", dest="do_import", metavar="FILE")
    args = parser.parse_args()
    if args.export:
        payload = asyncio.run(export_catalogues())
        json.dump(payload, sys.stdout, ensure_ascii=False, indent=2)
        sys.stdout.write("\n")
        return 0
    path = args.do_import
    with open(path, encoding="utf-8") as handle:
        payload = json.load(handle)
    if not isinstance(payload, dict):
        raise SystemExit("Invalid catalogue JSON")
    counts = asyncio.run(import_catalogues(payload))
    print(json.dumps({"ok": True, **counts}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
