import { useEffect, useId, useRef, useState } from "react"

import { Button, Input, Textarea } from "@/ui/controls"

import {
  fetchMapsConfig,
  loadGoogleMaps,
  mapsSearchUrl,
  type MapsConfig,
} from "./loadGoogleMaps"

export type AddressValue = {
  address: string
  latitude: number | null
  longitude: number | null
  place_id: string | null
}

type Props = {
  value: AddressValue
  onChange: (value: AddressValue) => void
  label?: string
  multiline?: boolean
  placeholder?: string
  className?: string
}

const DARK_STYLES: google.maps.MapTypeStyle[] = [
  { elementType: "geometry", stylers: [{ color: "#1f1f1f" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#d4d4d8" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#09090b" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#3f3f46" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#09090b" }] },
]

export function AddressMapPicker({
  value,
  onChange,
  label = "Dirección",
  multiline = false,
  placeholder = "Calle, número, colonia…",
  className,
}: Props) {
  const inputId = useId()
  const mapRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const mapInstance = useRef<google.maps.Map | null>(null)
  const markerRef = useRef<google.maps.Marker | null>(null)
  const geocoderRef = useRef<google.maps.Geocoder | null>(null)
  const [config, setConfig] = useState<MapsConfig | null>(null)
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchMapsConfig().then((next) => {
      if (!cancelled) setConfig(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!config?.enabled || !config.google_maps_api_key) return
    let cancelled = false
    void loadGoogleMaps(config.google_maps_api_key)
      .then(() => {
        if (cancelled || !mapRef.current) return
        const center = {
          lat: value.latitude ?? config.default_lat,
          lng: value.longitude ?? config.default_lng,
        }
        const map = new google.maps.Map(mapRef.current, {
          center,
          zoom: value.latitude != null ? 16 : 13,
          disableDefaultUI: true,
          zoomControl: true,
          styles: DARK_STYLES,
        })
        const marker = new google.maps.Marker({
          map,
          position: center,
          draggable: true,
        })
        const geocoder = new google.maps.Geocoder()
        mapInstance.current = map
        markerRef.current = marker
        geocoderRef.current = geocoder
        setReady(true)

        marker.addListener("dragend", () => {
          const position = marker.getPosition()
          if (!position) return
          void reverseGeocode(position.lat(), position.lng(), true)
        })
        map.addListener("click", (event: google.maps.MapMouseEvent) => {
          if (!event.latLng) return
          marker.setPosition(event.latLng)
          void reverseGeocode(event.latLng.lat(), event.latLng.lng(), true)
        })

        if (inputRef.current) {
          let sessionToken = new google.maps.places.AutocompleteSessionToken()
          const autocomplete = new google.maps.places.Autocomplete(inputRef.current, {
            componentRestrictions: { country: "mx" },
            fields: ["formatted_address", "geometry", "place_id", "name"],
          })
          // sessionToken is supported by Places billing but omitted from AutocompleteOptions typings
          autocomplete.setOptions({
            sessionToken,
          } as google.maps.places.AutocompleteOptions)
          autocomplete.addListener("place_changed", () => {
            const place = autocomplete.getPlace()
            const location = place.geometry?.location
            if (!location) return
            const next: AddressValue = {
              address: place.formatted_address || place.name || value.address,
              latitude: location.lat(),
              longitude: location.lng(),
              place_id: place.place_id || null,
            }
            marker.setPosition(location)
            map.panTo(location)
            map.setZoom(16)
            onChange(next)
            sessionToken = new google.maps.places.AutocompleteSessionToken()
            autocomplete.setOptions({
              sessionToken,
            } as google.maps.places.AutocompleteOptions)
          })
        }
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message || "No se pudo cargar Google Maps")
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- init once when config arrives
  }, [config?.enabled, config?.google_maps_api_key])

  useEffect(() => {
    if (!ready || !markerRef.current || !mapInstance.current) return
    if (value.latitude == null || value.longitude == null) return
    const position = { lat: value.latitude, lng: value.longitude }
    markerRef.current.setPosition(position)
    mapInstance.current.panTo(position)
  }, [value.latitude, value.longitude, ready])

  async function reverseGeocode(lat: number, lng: number, updateAddress: boolean) {
    const geocoder = geocoderRef.current
    if (!geocoder) {
      onChange({
        ...value,
        latitude: lat,
        longitude: lng,
      })
      return
    }
    geocoder.geocode({ location: { lat, lng } }, (results, status) => {
      const first = results?.[0]
      onChange({
        address:
          updateAddress && first?.formatted_address
            ? first.formatted_address
            : value.address,
        latitude: lat,
        longitude: lng,
        place_id: first?.place_id || value.place_id,
      })
      if (status !== "OK" && status !== "ZERO_RESULTS") {
        setError("No se pudo obtener la dirección exacta del pin")
      } else {
        setError("")
      }
    })
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError("Tu navegador no soporta geolocalización")
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude
        const lng = position.coords.longitude
        markerRef.current?.setPosition({ lat, lng })
        mapInstance.current?.panTo({ lat, lng })
        mapInstance.current?.setZoom(16)
        void reverseGeocode(lat, lng, true)
      },
      () => setError("No pudimos obtener tu ubicación"),
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const fallbackField = multiline ? (
    <Textarea
      label={label}
      value={value.address}
      onValueChange={(address) =>
        onChange({ ...value, address, latitude: null, longitude: null, place_id: null })
      }
      className={className}
    />
  ) : (
    <Input
      label={label}
      value={value.address}
      onValueChange={(address) =>
        onChange({ ...value, address, latitude: null, longitude: null, place_id: null })
      }
      placeholder={placeholder}
      className={className}
    />
  )

  if (!config) {
    return fallbackField
  }

  if (!config.enabled) {
    return fallbackField
  }

  return (
    <div className={`space-y-3 ${className ?? ""}`}>
      <label className="block text-sm font-medium text-zinc-200" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        ref={(node) => {
          inputRef.current = node
        }}
        className="w-full rounded-xl border border-zinc-700 bg-background-tertiary px-3 py-3 text-base text-white"
        value={value.address}
        placeholder={placeholder}
        onChange={(event) => onChange({ ...value, address: event.target.value })}
      />
      <div
        ref={mapRef}
        className="h-56 w-full overflow-hidden rounded-xl border border-zinc-800/80"
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="bordered" size="sm" onPress={useMyLocation}>
          Usar mi ubicación actual
        </Button>
        {value.latitude != null && value.longitude != null ? (
          <a
            className="inline-flex items-center rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200"
            href={mapsSearchUrl(value.latitude, value.longitude)}
            target="_blank"
            rel="noreferrer"
          >
            Abrir en Google Maps
          </a>
        ) : null}
      </div>
      {error ? <p className="text-sm text-red-400">{error}</p> : null}
    </div>
  )
}

export function MiniMapPin({
  latitude,
  longitude,
  className,
}: {
  latitude: number
  longitude: number
  className?: string
}) {
  const mapRef = useRef<HTMLDivElement | null>(null)
  const [config, setConfig] = useState<MapsConfig | null>(null)

  useEffect(() => {
    void fetchMapsConfig().then(setConfig)
  }, [])

  useEffect(() => {
    if (!config?.enabled || !config.google_maps_api_key || !mapRef.current) return
    void loadGoogleMaps(config.google_maps_api_key).then(() => {
      if (!mapRef.current) return
      const map = new google.maps.Map(mapRef.current, {
        center: { lat: latitude, lng: longitude },
        zoom: 15,
        disableDefaultUI: true,
        styles: DARK_STYLES,
      })
      new google.maps.Marker({
        map,
        position: { lat: latitude, lng: longitude },
      })
    })
  }, [config, latitude, longitude])

  if (!config?.enabled) {
    return (
      <a
        className="text-sm text-accent"
        href={mapsSearchUrl(latitude, longitude)}
        target="_blank"
        rel="noreferrer"
      >
        Abrir en Google Maps
      </a>
    )
  }

  return (
    <div className={className}>
      <div
        ref={mapRef}
        className="h-40 w-full overflow-hidden rounded-xl border border-zinc-800/80"
      />
      <a
        className="mt-2 inline-block text-sm text-accent"
        href={mapsSearchUrl(latitude, longitude)}
        target="_blank"
        rel="noreferrer"
      >
        Abrir ruta en Google Maps
      </a>
    </div>
  )
}
