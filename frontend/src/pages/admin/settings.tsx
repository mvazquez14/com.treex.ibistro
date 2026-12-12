import { MapPin } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { toast } from "@heroui/react"

import { api, patchBody } from "@/api"
import {
  LocalFormActions,
  SettingsField as FormRow,
  SettingsSection as FormSection,
  SettingsSectionForm as SettingsShell,
} from "@/components/ui-kit"
import { loadGoogleMaps } from "@/components/maps/loadGoogleMaps"
import { Input } from "@/ui/controls"

type PlatformSettings = {
  id: string
  google_maps_api_key: string
  google_maps_api_key_masked: string
  default_map_lat: number
  default_map_lng: number
  has_api_key: boolean
}

export function AdminSettingsPage() {
  const client = useQueryClient()
  const [apiKey, setApiKey] = useState("")
  const [lat, setLat] = useState("20.6767")
  const [lng, setLng] = useState("-103.3475")
  const [previewError, setPreviewError] = useState("")
  const mapRef = useRef<HTMLDivElement | null>(null)
  const mapInstance = useRef<google.maps.Map | null>(null)
  const markerRef = useRef<google.maps.Marker | null>(null)

  const settings = useQuery({
    queryKey: ["platform-settings"],
    queryFn: () => api<PlatformSettings>("/platform/settings"),
  })

  useEffect(() => {
    if (!settings.data) return
    setApiKey("")
    setLat(String(settings.data.default_map_lat))
    setLng(String(settings.data.default_map_lng))
  }, [settings.data])

  useEffect(() => {
    const key = apiKey.trim() || settings.data?.google_maps_api_key || ""
    const latitude = Number(lat)
    const longitude = Number(lng)
    if (!key || !mapRef.current || Number.isNaN(latitude) || Number.isNaN(longitude)) {
      setPreviewError(key ? "" : "Configura una API key para previsualizar el mapa.")
      return
    }
    let cancelled = false
    setPreviewError("")
    void loadGoogleMaps(key)
      .then(() => {
        if (cancelled || !mapRef.current) return
        const center = { lat: latitude, lng: longitude }
        if (!mapInstance.current) {
          mapInstance.current = new google.maps.Map(mapRef.current, {
            center,
            zoom: 13,
            disableDefaultUI: true,
            zoomControl: true,
            styles: [
              { elementType: "geometry", stylers: [{ color: "#1f1f1f" }] },
              { elementType: "labels.text.fill", stylers: [{ color: "#d4d4d8" }] },
              { featureType: "road", elementType: "geometry", stylers: [{ color: "#3f3f46" }] },
              { featureType: "water", elementType: "geometry", stylers: [{ color: "#09090b" }] },
            ],
          })
          markerRef.current = new google.maps.Marker({ position: center, map: mapInstance.current })
        } else {
          mapInstance.current.setCenter(center)
          markerRef.current?.setPosition(center)
        }
      })
      .catch(() => {
        if (!cancelled) setPreviewError("No se pudo cargar Google Maps con esa API key.")
      })
    return () => {
      cancelled = true
    }
  }, [apiKey, lat, lng, settings.data?.google_maps_api_key])

  function reset() {
    if (!settings.data) return
    setApiKey("")
    setLat(String(settings.data.default_map_lat))
    setLng(String(settings.data.default_map_lng))
  }

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, string | number> = {
        default_map_lat: Number(lat),
        default_map_lng: Number(lng),
      }
      if (apiKey.trim()) body.google_maps_api_key = apiKey.trim()
      return api("/platform/settings", patchBody(body))
    },
    onSuccess: async () => {
      toast.success("Integraciones actualizadas")
      setApiKey("")
      await client.invalidateQueries({ queryKey: ["platform-settings"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  return (
    <SettingsShell
      icon={<MapPin width={22} height={22} />}
      title="Integraciones y Mapa"
      description="API key de Google Maps y centro por defecto para direcciones en toda la plataforma."
      onReset={reset}
    >
      <FormSection
        title="Google Maps"
        description="La clave se usa en el dashboard, onboarding y vistas públicas que muestran mapas."
      >
        <FormRow label="API key">
          <Input
            label="API key"
            hideLabel
            type="password"
            value={apiKey}
            onValueChange={setApiKey}
            placeholder={
              settings.data?.has_api_key
                ? `Guardada: ${settings.data.google_maps_api_key_masked}`
                : "AIza…"
            }
          />
        </FormRow>
        <FormRow label="Latitud por defecto">
          <Input label="Latitud" hideLabel value={lat} onValueChange={setLat} />
        </FormRow>
        <FormRow label="Longitud por defecto">
          <Input label="Longitud" hideLabel value={lng} onValueChange={setLng} />
        </FormRow>
        <FormRow label="Vista previa">
          <div className="space-y-2">
            {previewError ? (
              <p className="rounded-lg border border-zinc-800 bg-background-tertiary px-3 py-2 text-sm text-zinc-400">
                {previewError}
              </p>
            ) : null}
            <div
              ref={mapRef}
              className="h-64 w-full overflow-hidden rounded-xl border border-zinc-800 bg-background-tertiary"
            />
          </div>
        </FormRow>
      </FormSection>
      <LocalFormActions
        saving={save.isPending}
        onSave={() => save.mutateAsync()}
        onCancel={reset}
        saveLabel="Guardar cambios"
      />
    </SettingsShell>
  )
}
