import { Popover } from "@heroui/react"
import { useEffect, useState } from "react"

const DISMISS_KEY = "ibistro.pwa.installDismissed"

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return true
  const media = window.matchMedia("(display-mode: standalone)").matches
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  )
  return media || iosStandalone
}

function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = navigator.userAgent
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const webkit = /WebKit/.test(ua)
  const chromeLike = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
  return iOS && webkit && !chromeLike
}

export function PwaInstallButton() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === "1"
    } catch {
      return false
    }
  })
  const [iosOpen, setIosOpen] = useState(false)
  const [standalone, setStandalone] = useState(true)

  useEffect(() => {
    setStandalone(isStandalone())
    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setDeferred(event as BeforeInstallPromptEvent)
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall)
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall)
  }, [])

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, "1")
    } catch {
      /* ignore */
    }
    setDismissed(true)
    setIosOpen(false)
  }

  async function installChrome() {
    if (!deferred) return
    await deferred.prompt()
    try {
      await deferred.userChoice
    } finally {
      setDeferred(null)
      dismiss()
    }
  }

  if (dismissed || standalone) return null

  const showIos = isIosSafari() && !deferred
  const showChrome = Boolean(deferred)
  if (!showIos && !showChrome) return null

  if (showChrome) {
    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => void installChrome()}
          className="inline-flex h-10 items-center rounded-full border border-zinc-700 bg-zinc-900 px-3 text-sm font-medium text-zinc-100 hover:bg-zinc-800"
        >
          Instalar App
        </button>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={dismiss}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
        >
          ×
        </button>
      </div>
    )
  }

  return (
    <Popover isOpen={iosOpen} onOpenChange={setIosOpen}>
      <div className="flex items-center gap-1">
        <Popover.Trigger className="inline-flex h-10 cursor-pointer items-center rounded-full border border-zinc-700 bg-zinc-900 px-3 text-sm font-medium text-zinc-100 hover:bg-zinc-800">
          Instalar App
        </Popover.Trigger>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={dismiss}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
        >
          ×
        </button>
      </div>
      <Popover.Content
        placement="bottom end"
        className="w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-800/80 bg-background-secondary p-4 shadow-2xl"
      >
        <Popover.Dialog className="outline-none">
          <p className="text-sm font-semibold text-white">Agregar a inicio</p>
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-sm text-zinc-300">
            <li>Toca Compartir en Safari</li>
            <li>Elige Agregar a pantalla de inicio</li>
          </ol>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}
