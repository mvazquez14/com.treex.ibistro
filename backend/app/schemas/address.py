"""Pydantic mixins for structured Mexican addresses."""

from __future__ import annotations

from pydantic import BaseModel, Field


class StructuredAddressFields(BaseModel):
    address_line1: str | None = None
    address_line2: str | None = None
    neighborhood: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    country: str | None = "México"
    address_notes: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    place_id: str | None = None


class StructuredAddressOut(BaseModel):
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


STRUCTURED_ADDRESS_FORM_FIELDS = (
    "address_line1",
    "address_line2",
    "neighborhood",
    "city",
    "state",
    "postal_code",
    "country",
    "address_notes",
)
