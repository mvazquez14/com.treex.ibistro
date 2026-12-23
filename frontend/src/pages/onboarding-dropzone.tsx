import { Button } from "@heroui/react"
import { useEffect, useState } from "react"

const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp"])

type LogoDropZoneProps = {
  file: File | null
  onFile: (file: File | null) => void
  inputId?: string
  heading?: string
  previewUrl?: string | null
  presentation?: "card" | "inline"
}

function formatWeight(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function LogoDropZone({
  file,
  onFile,
  inputId = "logo-file",
  heading = "Logo del negocio",
  previewUrl = null,
}: LogoDropZoneProps) {
  const [message, setMessage] = useState("")
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    if (!file) {
      setPreview(previewUrl)
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file, previewUrl])

  function take(next: File | undefined) {
    if (!next) return
    if (!ALLOWED.has(next.type)) {
      setMessage("La imagen debe ser PNG, JPG o WEBP.")
      return
    }
    if (next.size > MAX_BYTES) {
      setMessage("La imagen no puede pesar más de 5 MB.")
      return
    }
    setMessage("")
    onFile(next)
  }

  const hasPreview = Boolean(preview || file)

  return (
    <div
      className="flex flex-col gap-4 rounded-2xl border border-dashed border-zinc-700/80 bg-zinc-950/60 p-6 transition-colors hover:border-accent/60 sm:flex-row sm:items-center"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        take(event.dataTransfer.files[0])
      }}
    >
      {preview ? (
        <img
          alt="Vista previa del logo"
          className="h-20 w-20 shrink-0 rounded-xl object-cover"
          src={preview}
        />
      ) : (
        <div className="grid h-20 w-20 shrink-0 place-items-center rounded-xl bg-zinc-900 text-sm text-zinc-500">
          Logo
        </div>
      )}

      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <p className="text-sm font-medium text-zinc-100">{heading}</p>
          <p className="mt-1 text-sm text-zinc-400">PNG, JPG o WEBP · máximo 5 MB</p>
          {file ? (
            <p className="mt-1 truncate text-sm text-zinc-300">
              {file.name} · {formatWeight(file.size)}
            </p>
          ) : null}
          {message ? <p className="mt-1 text-sm text-red-400">{message}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="rounded-full bg-zinc-900 border border-zinc-700/80 text-zinc-100"
            onPress={() => document.getElementById(inputId)?.click()}
          >
            {hasPreview ? "Cambiar imagen" : "Elegir imagen"}
          </Button>
          {hasPreview ? (
            <Button
              variant="outline"
              className="rounded-full bg-zinc-900 border border-zinc-700/80 text-zinc-100"
              onPress={() => {
                setMessage("")
                onFile(null)
              }}
            >
              Quitar
            </Button>
          ) : null}
        </div>
      </div>

      <input
        id={inputId}
        className="sr-only"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => take(event.target.files?.[0])}
      />
    </div>
  )
}
