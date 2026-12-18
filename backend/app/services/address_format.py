"""Structured address helpers shared by models, APIs, and map pickers."""

from __future__ import annotations

from dataclasses import asdict, dataclass, fields
from typing import Any, Mapping


@dataclass(slots=True)
class StructuredAddress:
    formatted_address: str = ""
    address_line1: str = ""
    address_line2: str = ""
    neighborhood: str = ""
    city: str = ""
    state: str = ""
    postal_code: str = ""
    country: str = "México"
    address_notes: str = ""
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


STRUCTURED_FIELD_NAMES = (
    "address_line1",
    "address_line2",
    "neighborhood",
    "city",
    "state",
    "postal_code",
    "country",
    "address_notes",
)


def _clean(value: object | None, *, limit: int | None = None) -> str:
    text = str(value or "").strip()
    if limit is not None:
        return text[:limit]
    return text


def format_one_line(
    *,
    address_line1: str = "",
    address_line2: str = "",
    neighborhood: str = "",
    city: str = "",
    state: str = "",
    postal_code: str = "",
    country: str = "México",
    fallback: str = "",
) -> str:
    """Build a Mexican single-line summary from structured parts."""
    street = _clean(address_line1, limit=255)
    interior = _clean(address_line2, limit=120)
    if street and interior:
        street = f"{street}, {interior}"
    parts = [
        street,
        _clean(neighborhood, limit=120),
        _clean(city, limit=120),
        _clean(state, limit=120),
        _clean(postal_code, limit=20),
    ]
    line = ", ".join(part for part in parts if part)
    country_name = _clean(country, limit=80) or "México"
    if line and country_name and country_name.lower() not in line.lower():
        line = f"{line}, {country_name}"
    if line:
        return line[:500]
    return _clean(fallback, limit=500)


def from_mapping(
    data: Mapping[str, Any] | None,
    *,
    flat_key: str = "formatted_address",
) -> StructuredAddress:
    raw = data or {}
    formatted = _clean(
        raw.get(flat_key) or raw.get("formatted_address") or raw.get("address") or "",
        limit=500,
    )
    address = StructuredAddress(
        formatted_address=formatted,
        address_line1=_clean(raw.get("address_line1"), limit=255),
        address_line2=_clean(raw.get("address_line2"), limit=120),
        neighborhood=_clean(raw.get("neighborhood"), limit=120),
        city=_clean(raw.get("city"), limit=120),
        state=_clean(raw.get("state"), limit=120),
        postal_code=_clean(raw.get("postal_code"), limit=20),
        country=_clean(raw.get("country"), limit=80) or "México",
        address_notes=_clean(raw.get("address_notes") or raw.get("delivery_references")),
        latitude=_as_float(raw.get("latitude")),
        longitude=_as_float(raw.get("longitude")),
        place_id=_clean(raw.get("place_id"), limit=255) or None,
    )
    if not address.formatted_address:
        address.formatted_address = format_one_line(
            address_line1=address.address_line1,
            address_line2=address.address_line2,
            neighborhood=address.neighborhood,
            city=address.city,
            state=address.state,
            postal_code=address.postal_code,
            country=address.country,
            fallback=formatted,
        )
    return address


def apply_structured_fields(target: Any, address: StructuredAddress) -> None:
    """Copy structured columns onto a SQLModel / ORM row."""
    for name in STRUCTURED_FIELD_NAMES:
        setattr(target, name, getattr(address, name))
    target.latitude = address.latitude
    target.longitude = address.longitude
    target.place_id = address.place_id


def structured_from_model(row: Any, *, flat_attr: str) -> StructuredAddress:
    flat = _clean(getattr(row, flat_attr, "") or "", limit=500)
    return StructuredAddress(
        formatted_address=flat,
        address_line1=_clean(getattr(row, "address_line1", None), limit=255),
        address_line2=_clean(getattr(row, "address_line2", None), limit=120),
        neighborhood=_clean(getattr(row, "neighborhood", None), limit=120),
        city=_clean(getattr(row, "city", None), limit=120),
        state=_clean(getattr(row, "state", None), limit=120),
        postal_code=_clean(getattr(row, "postal_code", None), limit=20),
        country=_clean(getattr(row, "country", None), limit=80) or "México",
        address_notes=_clean(
            getattr(row, "address_notes", None)
            or getattr(row, "delivery_references", None)
        ),
        latitude=getattr(row, "latitude", None),
        longitude=getattr(row, "longitude", None),
        place_id=(getattr(row, "place_id", None) or None),
    )


def structured_payload(row: Any, *, flat_attr: str) -> dict[str, Any]:
    return structured_from_model(row, flat_attr=flat_attr).as_dict()


def parse_google_components(
    components: list[Mapping[str, Any]] | None,
    *,
    formatted_address: str = "",
    latitude: float | None = None,
    longitude: float | None = None,
    place_id: str | None = None,
) -> StructuredAddress:
    """Parse Places / Geocoder address_components into StructuredAddress."""
    by_type: dict[str, str] = {}
    for component in components or []:
        types = component.get("types") or []
        long_name = _clean(component.get("long_name"))
        short_name = _clean(component.get("short_name"))
        for type_name in types:
            if type_name not in by_type and long_name:
                by_type[type_name] = long_name
            if type_name == "country" and short_name:
                by_type["country_short"] = short_name

    route = by_type.get("route", "")
    street_number = by_type.get("street_number", "")
    if route and street_number:
        line1 = f"{route} {street_number}"
    else:
        line1 = route or street_number or ""

    neighborhood = (
        by_type.get("sublocality_level_1")
        or by_type.get("neighborhood")
        or by_type.get("sublocality")
        or ""
    )
    city = (
        by_type.get("locality")
        or by_type.get("administrative_area_level_2")
        or ""
    )
    state = by_type.get("administrative_area_level_1", "")
    postal_code = by_type.get("postal_code", "")
    country = by_type.get("country") or "México"

    address = StructuredAddress(
        address_line1=line1,
        neighborhood=neighborhood,
        city=city,
        state=state,
        postal_code=postal_code,
        country=country,
        latitude=latitude,
        longitude=longitude,
        place_id=(place_id or None),
    )
    address.formatted_address = format_one_line(
        address_line1=address.address_line1,
        neighborhood=address.neighborhood,
        city=address.city,
        state=address.state,
        postal_code=address.postal_code,
        country=address.country,
        fallback=formatted_address,
    ) or _clean(formatted_address, limit=500)
    return address


def resolve_flat_address(
    *,
    structured: StructuredAddress | None = None,
    explicit_flat: str = "",
) -> str:
    if structured is None:
        return _clean(explicit_flat, limit=500)
    rebuilt = format_one_line(
        address_line1=structured.address_line1,
        address_line2=structured.address_line2,
        neighborhood=structured.neighborhood,
        city=structured.city,
        state=structured.state,
        postal_code=structured.postal_code,
        country=structured.country,
        fallback=structured.formatted_address or explicit_flat,
    )
    return rebuilt or _clean(explicit_flat, limit=500)


def _as_float(value: object | None) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


def empty_structured_dict() -> dict[str, Any]:
    return {field.name: getattr(StructuredAddress(), field.name) for field in fields(StructuredAddress)}
