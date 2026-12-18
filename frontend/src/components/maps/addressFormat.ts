export type StructuredAddress = {
  formatted_address: string
  address_line1: string
  address_line2: string
  neighborhood: string
  city: string
  state: string
  postal_code: string
  country: string
  address_notes: string
  latitude: number | null
  longitude: number | null
  place_id: string | null
}

/** Legacy alias used by older call sites (`address` == formatted summary). */
export type AddressValue = StructuredAddress & { address?: string }

export function emptyStructuredAddress(
  partial?: Partial<StructuredAddress>,
): StructuredAddress {
  return {
    formatted_address: "",
    address_line1: "",
    address_line2: "",
    neighborhood: "",
    city: "",
    state: "",
    postal_code: "",
    country: "México",
    address_notes: "",
    latitude: null,
    longitude: null,
    place_id: null,
    ...partial,
  }
}

export function formatOneLine(value: StructuredAddress): string {
  const street = value.address_line1.trim()
  const interior = value.address_line2.trim()
  const line1 = street && interior ? `${street}, ${interior}` : street || interior
  const parts = [
    line1,
    value.neighborhood.trim(),
    value.city.trim(),
    value.state.trim(),
    value.postal_code.trim(),
  ].filter(Boolean)
  let line = parts.join(", ")
  const country = value.country.trim() || "México"
  if (line && country && !line.toLowerCase().includes(country.toLowerCase())) {
    line = `${line}, ${country}`
  }
  return (line || value.formatted_address.trim()).slice(0, 500)
}

export function withFormatted(value: StructuredAddress): StructuredAddress {
  return {
    ...value,
    formatted_address: formatOneLine(value),
  }
}

export function fromLegacyAddress(value: {
  address?: string
  formatted_address?: string
  address_line1?: string | null
  address_line2?: string | null
  neighborhood?: string | null
  city?: string | null
  state?: string | null
  postal_code?: string | null
  country?: string | null
  address_notes?: string | null
  latitude?: number | null
  longitude?: number | null
  place_id?: string | null
}): StructuredAddress {
  return emptyStructuredAddress({
    formatted_address: value.formatted_address || value.address || "",
    address_line1: value.address_line1 || "",
    address_line2: value.address_line2 || "",
    neighborhood: value.neighborhood || "",
    city: value.city || "",
    state: value.state || "",
    postal_code: value.postal_code || "",
    country: value.country || "México",
    address_notes: value.address_notes || "",
    latitude: value.latitude ?? null,
    longitude: value.longitude ?? null,
    place_id: value.place_id ?? null,
  })
}

type AddressComponent = {
  long_name?: string
  short_name?: string
  types?: string[]
}

export function parseGoogleComponents(
  components: AddressComponent[] | undefined,
  meta: {
    formatted_address?: string
    latitude?: number | null
    longitude?: number | null
    place_id?: string | null
    address_notes?: string
  } = {},
): StructuredAddress {
  const byType: Record<string, string> = {}
  for (const component of components || []) {
    const longName = (component.long_name || "").trim()
    for (const typeName of component.types || []) {
      if (!byType[typeName] && longName) byType[typeName] = longName
    }
  }
  const route = byType.route || ""
  const streetNumber = byType.street_number || ""
  const address_line1 =
    route && streetNumber ? `${route} ${streetNumber}` : route || streetNumber
  const next = emptyStructuredAddress({
    address_line1,
    neighborhood:
      byType.sublocality_level_1 || byType.neighborhood || byType.sublocality || "",
    city: byType.locality || byType.administrative_area_level_2 || "",
    state: byType.administrative_area_level_1 || "",
    postal_code: byType.postal_code || "",
    country: byType.country || "México",
    address_notes: meta.address_notes || "",
    latitude: meta.latitude ?? null,
    longitude: meta.longitude ?? null,
    place_id: meta.place_id ?? null,
  })
  next.formatted_address =
    formatOneLine(next) || (meta.formatted_address || "").trim()
  return next
}
