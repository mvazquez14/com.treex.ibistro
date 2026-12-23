import { Xmark } from "@gravity-ui/icons"
import { useEffect, useLayoutEffect, useMemo, useState } from "react"

import { completeTutorial, type Session } from "@/api"
import { isPureRestaurant } from "@/components/ui-kit/AppShell"
import { Button } from "@/ui/controls"

type TourStep = {
  tour: string
  title: string
  body: string
}

type Rect = { top: number; left: number; width: number; height: number }

function buildSteps(session: Session): TourStep[] {
  const types = session.provider_types?.length
    ? session.provider_types
    : [session.provider_type || "catering"]
  const hasRestaurant = types.includes("restaurant")
  const hasCatering = types.includes("catering")
  const pureRestaurant = isPureRestaurant(types)

  const catalogBody = hasRestaurant
    ? "Aquí administras tu carta y variantes."
    : hasCatering
      ? "Tus recetas, insumos y paquetes."
      : "Tus paquetes y servicios."

  const operationsBody =
    hasRestaurant || pureRestaurant
      ? "Gestiona Pedidos en Vivo y tu Punto de Venta (POS)."
      : "Cotizaciones y Reservaciones para tus eventos y servicios."

  const landingHint = session.slug
    ? `Comparte este enlace (/c/${session.slug}) en tus redes y WhatsApp para recibir cotizaciones o pedidos 24/7.`
    : "Comparte este enlace en tus redes y WhatsApp para recibir cotizaciones o pedidos 24/7."

  return [
    {
      tour: "dashboard",
      title: "Dashboard / Resumen",
      body: "KPIs principales y accesos rápidos de tu negocio en iBistro.",
    },
    {
      tour: "catalog",
      title: "Catálogo / Menú",
      body: catalogBody,
    },
    {
      tour: "operations",
      title: "Operación",
      body: operationsBody,
    },
    {
      tour: "calendar",
      title: "Calendario",
      body: "Visualiza tus eventos confirmados y pedidos programados.",
    },
    {
      tour: "micro-landing",
      title: "Tu Micro-Landing",
      body: landingHint,
    },
    {
      tour: "settings",
      title: "Configuración / Facturación",
      body: "Ajusta tu ubicación en el mapa, horarios, pagos y tu suscripción de iBistro.",
    },
  ]
}

function readRect(tour: string): Rect | null {
  const preferred =
    tour === "settings"
      ? document.querySelector<HTMLElement>('[data-tour="settings"]') ||
        document.querySelector<HTMLElement>('[data-tour="billing"]')
      : document.querySelector<HTMLElement>(`[data-tour="${tour}"]`)
  if (!preferred) return null
  const box = preferred.getBoundingClientRect()
  if (box.width < 1 && box.height < 1) return null
  return {
    top: box.top,
    left: box.left,
    width: box.width,
    height: box.height,
  }
}

function padRect(rect: Rect, pad = 8): Rect {
  return {
    top: Math.max(0, rect.top - pad),
    left: Math.max(0, rect.left - pad),
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
  }
}

export function DashboardTour({
  session,
  open,
  onCompleted,
}: {
  session: Session
  open: boolean
  onCompleted: () => void
}) {
  const steps = useMemo(() => buildSteps(session), [session])
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<Rect | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      setIndex(0)
      setRect(null)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const step = steps[index]
    if (!step) return

    const measure = () => setRect(readRect(step.tour))
    measure()
    const timer = window.setTimeout(measure, 80)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [open, index, steps])

  if (!open) return null

  const step = steps[index]
  const total = steps.length
  const isLast = index >= total - 1
  const highlight = rect ? padRect(rect) : null

  const popoverStyle = (() => {
    if (!highlight) {
      return {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
      } as const
    }
    const preferBelow = highlight.top + highlight.height + 16 + 220 < window.innerHeight
    const top = preferBelow
      ? highlight.top + highlight.height + 16
      : Math.max(16, highlight.top - 16 - 220)
    const left = Math.min(
      Math.max(16, highlight.left),
      Math.max(16, window.innerWidth - 360),
    )
    return { top, left, transform: "none" } as const
  })()

  async function finish() {
    if (saving) return
    setSaving(true)
    try {
      await completeTutorial()
    } catch {
      // Still close locally; user can retry via Ver tutorial.
    } finally {
      setSaving(false)
      onCompleted()
    }
  }

  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="Tutorial de iBistro">
      {highlight ? (
        <div
          className="pointer-events-none absolute rounded-xl border-2 border-accent ring-2 ring-accent"
          style={{
            top: highlight.top,
            left: highlight.left,
            width: highlight.width,
            height: highlight.height,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.72)",
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/70" />
      )}

      <div
        className="absolute z-[81] w-[min(100%-2rem,22rem)] rounded-xl border border-accent/60 bg-background-secondary p-5 shadow-2xl"
        style={popoverStyle}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-zinc-400">
              Paso {index + 1} de {total}
            </p>
            <h3 className="mt-1 text-lg font-semibold text-white">{step?.title}</h3>
          </div>
          <button
            type="button"
            aria-label="Cerrar tutorial"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 hover:bg-background-tertiary hover:text-white"
            onClick={() => void finish()}
          >
            <Xmark width={16} height={16} />
          </button>
        </div>
        <p className="text-base leading-normal text-zinc-300">{step?.body}</p>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="text-sm font-medium text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
            onClick={() => void finish()}
          >
            Omitir tutorial
          </button>
          <div className="flex items-center gap-2">
            {index > 0 ? (
              <Button variant="bordered" onPress={() => setIndex((value) => Math.max(0, value - 1))}>
                Anterior
              </Button>
            ) : null}
            {isLast ? (
              <Button color="primary" isPending={saving} onPress={() => void finish()}>
                Finalizar
              </Button>
            ) : (
              <Button color="primary" onPress={() => setIndex((value) => Math.min(total - 1, value + 1))}>
                Siguiente
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
