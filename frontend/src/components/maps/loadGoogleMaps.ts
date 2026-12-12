import { api } from "@/api"

export type MapsConfig = {
  google_maps_api_key: string
  default_lat: number
  default_lng: number
  enabled: boolean
}

type GoogleMapsWindow = Window & {
  google?: typeof google
  __ibistroMapsReady?: Promise<void>
  __ibistroMapsCallback?: () => void
  gm_authFailure?: () => void
}

let configPromise: Promise<MapsConfig> | null = null

export function fetchMapsConfig(): Promise<MapsConfig> {
  if (!configPromise) {
    configPromise = api<MapsConfig>("/public/maps-config").catch(() => ({
      google_maps_api_key: "",
      default_lat: 20.6767,
      default_lng: -103.3475,
      enabled: false,
    }))
  }
  return configPromise
}

export function loadGoogleMaps(apiKey: string): Promise<void> {
  const win = window as GoogleMapsWindow
  if (win.google?.maps) return Promise.resolve()
  if (win.__ibistroMapsReady) return win.__ibistroMapsReady

  win.__ibistroMapsReady = new Promise((resolve, reject) => {
    win.__ibistroMapsCallback = () => resolve()
    win.gm_authFailure = () => reject(new Error("API Key inválida o restringida"))
    const existing = document.getElementById("ibistro-google-maps")
    if (existing) return
    const script = document.createElement("script")
    script.id = "ibistro-google-maps"
    script.async = true
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey,
    )}&libraries=places&callback=__ibistroMapsCallback`
    script.onerror = () => reject(new Error("No se pudo cargar Google Maps"))
    document.head.appendChild(script)
  })
  return win.__ibistroMapsReady
}

export function mapsSearchUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}
