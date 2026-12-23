import {
  AdvancedMarker,
  APIProvider,
  Map,
  Pin,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps"
import { useEffect, useId, useRef, useState } from "react"

import { Button, Input, Textarea } from "@/ui/controls"

import {
  emptyStructuredAddress,
  parseGoogleComponents,
  withFormatted,
  type StructuredAddress,
} from "./addressFormat"
import { fetchMapsConfig, mapsSearchUrl, type MapsConfig } from "./loadGoogleMaps"

export type { StructuredAddress, AddressValue } from "./addressFormat"
export { emptyStructuredAddress, fromLegacyAddress, withFormatted } from "./addressFormat"

/** Cloud demo Map ID required by AdvancedMarker / Pin. */
const MAP_ID = "DEMO_MAP_ID"

type Props = {
  value: StructuredAddress
  onChange: (value: StructuredAddress) => void
  label?: string
  placeholder?: string
  className?: string
  /** @deprecated Kept for call-site compatibility; structured fields always shown. */
  multiline?: boolean
}

function patchField(
  value: StructuredAddress,
  key: keyof StructuredAddress,
  next: string,
): StructuredAddress {
  return withFormatted({ ...value, [key]: next })
}

function ExtendedFields({
  value,
  onChange,
}: {
  value: StructuredAddress
  onChange: (value: StructuredAddress) => void
}) {
  return (
    <div className="space-y-4">
      <Input
        label="Calle y número"
        value={value.address_line1}
        placeholder="Av. México 1234"
        onValueChange={(next) => onChange(patchField(value, "address_line1", next))}
      />
      <Input
        label="Interior / Depto / Piso / Coto"
        value={value.address_line2}
        placeholder="Depto 3B, piso 2 (opcional)"
        onValueChange={(next) => onChange(patchField(value, "address_line2", next))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Colonia"
          value={value.neighborhood}
          onValueChange={(next) => onChange(patchField(value, "neighborhood", next))}
        />
        <Input
          label="Ciudad"
          value={value.city}
          onValueChange={(next) => onChange(patchField(value, "city", next))}
        />
        <Input
          label="Estado"
          value={value.state}
          onValueChange={(next) => onChange(patchField(value, "state", next))}
        />
        <Input
          label="Código postal"
          value={value.postal_code}
          onValueChange={(next) => onChange(patchField(value, "postal_code", next))}
        />
      </div>
      <Textarea
        label="Notas / Referencias de llegada"
        value={value.address_notes}
        onValueChange={(next) => onChange(patchField(value, "address_notes", next))}
      />
    </div>
  )
}

function reverseGeocode(
  lat: number,
  lng: number,
  value: StructuredAddress,
  onChange: (value: StructuredAddress) => void,
) {
  if (!window.google?.maps?.Geocoder) {
    onChange({ ...value, latitude: lat, longitude: lng })
    return
  }
  const geocoder = new google.maps.Geocoder()
  geocoder.geocode({ location: { lat, lng } }, (results, status) => {
    const first = results?.[0]
    if (first) {
      onChange(
        parseGoogleComponents(first.address_components, {
          formatted_address: first.formatted_address,
          latitude: lat,
          longitude: lng,
          place_id: first.place_id || value.place_id,
          address_notes: value.address_notes,
        }),
      )
      return
    }
    onChange({ ...value, latitude: lat, longitude: lng })
    void status
  })
}

function AutocompleteSearch({
  value,
  onChange,
  label,
  placeholder,
  inputId,
}: {
  value: StructuredAddress
  onChange: (value: StructuredAddress) => void
  label: string
  placeholder: string
  inputId: string
}) {
  const places = useMapsLibrary("places")
  const inputRef = useRef<HTMLInputElement | null>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const focusedRef = useRef(false)

  valueRef.current = value
  onChangeRef.current = onChange

  // Sync from map / reverse-geocode only when the user is not typing.
  useEffect(() => {
    const input = inputRef.current
    if (!input || focusedRef.current) return
    if (input.value === value.formatted_address) return
    input.value = value.formatted_address
  }, [value.formatted_address])

  useEffect(() => {
    if (!places || !inputRef.current) return
    let sessionToken = new places.AutocompleteSessionToken()
    const autocomplete = new places.Autocomplete(inputRef.current, {
      componentRestrictions: { country: "mx" },
      fields: ["formatted_address", "geometry", "place_id", "name", "address_components"],
    })
    autocomplete.setOptions({
      sessionToken,
    } as google.maps.places.AutocompleteOptions)
    const listener = autocomplete.addListener("place_changed", () => {
      const place = autocomplete.getPlace()
      const location = place.geometry?.location
      if (!location) return
      const current = valueRef.current
      const parsed = parseGoogleComponents(place.address_components, {
        formatted_address: place.formatted_address || place.name || current.formatted_address,
        latitude: location.lat(),
        longitude: location.lng(),
        place_id: place.place_id || null,
        address_notes: current.address_notes,
      })
      if (inputRef.current) inputRef.current.value = parsed.formatted_address
      onChangeRef.current(parsed)
      sessionToken = new places.AutocompleteSessionToken()
      autocomplete.setOptions({
        sessionToken,
      } as google.maps.places.AutocompleteOptions)
    })
    return () => {
      google.maps.event.removeListener(listener)
      google.maps.event.clearInstanceListeners(autocomplete)
    }
  }, [places])

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-zinc-200" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        ref={inputRef}
        type="text"
        autoComplete="off"
        defaultValue={value.formatted_address}
        className="w-full rounded-xl border border-zinc-700 bg-background-tertiary px-3 py-3 text-base text-white"
        placeholder={placeholder}
        onFocus={() => {
          focusedRef.current = true
        }}
        onBlur={() => {
          focusedRef.current = false
          const typed = inputRef.current?.value?.trim() ?? ""
          // Keep free-text if the user typed without picking a suggestion.
          if (typed && typed !== valueRef.current.formatted_address) {
            onChangeRef.current(
              withFormatted({
                ...valueRef.current,
                formatted_address: typed,
              }),
            )
          }
        }}
      />
    </div>
  )
}

function MapInteractions({
  value,
  onChange,
}: {
  value: StructuredAddress
  onChange: (value: StructuredAddress) => void
}) {
  const map = useMap()
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  valueRef.current = value
  onChangeRef.current = onChange

  useEffect(() => {
    if (!map) return
    const listener = map.addListener("click", (event: google.maps.MapMouseEvent) => {
      if (!event.latLng) return
      reverseGeocode(
        event.latLng.lat(),
        event.latLng.lng(),
        valueRef.current,
        onChangeRef.current,
      )
    })
    return () => {
      google.maps.event.removeListener(listener)
    }
  }, [map])

  useEffect(() => {
    if (!map || value.latitude == null || value.longitude == null) return
    map.panTo({ lat: value.latitude, lng: value.longitude })
  }, [map, value.latitude, value.longitude])

  return null
}

function InteractiveMapBody({
  value,
  onChange,
  config,
  label,
  placeholder,
  inputId,
}: {
  value: StructuredAddress
  onChange: (value: StructuredAddress) => void
  config: MapsConfig
  label: string
  placeholder: string
  inputId: string
}) {
  const [error, setError] = useState("")
  const center = {
    lat: value.latitude ?? config.default_lat,
    lng: value.longitude ?? config.default_lng,
  }
  const markerPosition =
    value.latitude != null && value.longitude != null
      ? { lat: value.latitude, lng: value.longitude }
      : center

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError("Tu navegador no soporta geolocalización")
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setError("")
        reverseGeocode(
          position.coords.latitude,
          position.coords.longitude,
          value,
          onChange,
        )
      },
      () => setError("No pudimos obtener tu ubicación"),
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  return (
    <div className="space-y-4">
      <AutocompleteSearch
        value={value}
        onChange={onChange}
        label={label}
        placeholder={placeholder}
        inputId={inputId}
      />
      <div className="h-56 w-full overflow-hidden rounded-xl border border-zinc-800/80">
        <Map
          colorScheme="DARK"
          defaultCenter={center}
          defaultZoom={value.latitude != null ? 16 : 13}
          gestureHandling="greedy"
          disableDefaultUI
          zoomControl
          mapId={MAP_ID}
          className="h-full w-full"
        >
          <MapInteractions value={value} onChange={onChange} />
          <AdvancedMarker
            position={markerPosition}
            draggable
            onDragEnd={(event) => {
              const lat = event.latLng?.lat()
              const lng = event.latLng?.lng()
              if (lat == null || lng == null) return
              reverseGeocode(lat, lng, value, onChange)
            }}
          >
            <Pin background="#FACC15" borderColor="#060604" glyphColor="#060604" />
          </AdvancedMarker>
        </Map>
      </div>
      <ExtendedFields value={value} onChange={onChange} />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="bordered"
          className="rounded-full bg-zinc-900 border border-zinc-700/80 text-zinc-100"
          onPress={useMyLocation}
        >
          Usar mi ubicación
        </Button>
        {value.latitude != null && value.longitude != null ? (
          <>
            <span className="text-sm tabular-nums text-zinc-400">
              {value.latitude.toFixed(6)}, {value.longitude.toFixed(6)}
            </span>
            <a
              className="text-sm font-medium text-accent"
              href={mapsSearchUrl(value.latitude, value.longitude)}
              target="_blank"
              rel="noreferrer"
            >
              Abrir en Google Maps ↗
            </a>
          </>
        ) : null}
      </div>
      {error ? <p className="text-sm text-red-400">{error}</p> : null}
    </div>
  )
}

export function AddressMapPicker({
  value,
  onChange,
  label = "Dirección",
  placeholder = "Busca calle, colonia o lugar…",
  className,
}: Props) {
  const inputId = useId()
  const [config, setConfig] = useState<MapsConfig | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchMapsConfig().then((next) => {
      if (!cancelled) setConfig(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!config) {
    return (
      <div className={`space-y-4 ${className ?? ""}`}>
        <ExtendedFields value={value} onChange={onChange} />
      </div>
    )
  }

  if (!config.enabled || !config.google_maps_api_key) {
    return (
      <div className={`space-y-4 ${className ?? ""}`}>
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          Mapas y autocompletado no están disponibles. Configura la API Key de Google Maps
          en Administrador → Integración Google Maps, o en la variable de entorno
          GOOGLE_MAPS_API_KEY.
        </p>
        <Input
          label={label}
          value={value.formatted_address}
          placeholder={placeholder}
          onValueChange={(next) =>
            onChange(withFormatted({ ...value, formatted_address: next }))
          }
        />
        <ExtendedFields value={value} onChange={onChange} />
      </div>
    )
  }

  return (
    <div className={`space-y-4 ${className ?? ""}`}>
      <APIProvider apiKey={config.google_maps_api_key} libraries={["places"]}>
        <InteractiveMapBody
          value={value}
          onChange={onChange}
          config={config}
          label={label}
          placeholder={placeholder}
          inputId={inputId}
        />
      </APIProvider>
    </div>
  )
}

function MiniMapInner({
  latitude,
  longitude,
}: {
  latitude: number
  longitude: number
}) {
  return (
    <Map
      colorScheme="DARK"
      defaultCenter={{ lat: latitude, lng: longitude }}
      defaultZoom={15}
      disableDefaultUI
      gestureHandling="none"
      mapId={MAP_ID}
      className="h-full w-full"
    >
      <AdvancedMarker position={{ lat: latitude, lng: longitude }}>
        <Pin background="#FACC15" borderColor="#060604" glyphColor="#060604" />
      </AdvancedMarker>
    </Map>
  )
}

export function MiniMapPin({
  latitude,
  longitude,
  className,
  routeLabel = "Abrir ruta en Google Maps",
}: {
  latitude: number
  longitude: number
  className?: string
  routeLabel?: string
}) {
  const [config, setConfig] = useState<MapsConfig | null>(null)

  useEffect(() => {
    void fetchMapsConfig().then(setConfig)
  }, [])

  if (!config?.enabled || !config.google_maps_api_key) {
    return (
      <a
        className="text-sm text-accent"
        href={mapsSearchUrl(latitude, longitude)}
        target="_blank"
        rel="noreferrer"
      >
        {routeLabel} ↗
      </a>
    )
  }

  return (
    <div className={className}>
      <div className="h-40 w-full overflow-hidden rounded-xl border border-zinc-800/80">
        <APIProvider apiKey={config.google_maps_api_key}>
          <MiniMapInner latitude={latitude} longitude={longitude} />
        </APIProvider>
      </div>
      <a
        className="mt-2 inline-block text-sm font-medium text-accent"
        href={mapsSearchUrl(latitude, longitude)}
        target="_blank"
        rel="noreferrer"
      >
        {routeLabel} ↗
      </a>
    </div>
  )
}

export function emptyAddressValue(): StructuredAddress {
  return emptyStructuredAddress()
}
