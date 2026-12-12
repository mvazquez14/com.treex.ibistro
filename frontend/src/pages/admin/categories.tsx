import { Modal } from "@heroui/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "@heroui/react"

import { api, jsonBody, patchBody } from "@/api"
import { RowActions } from "@/components/master/RowActions"
import { DataTableCard as MasterTable, StatusPill } from "@/components/ui-kit"
import { Button, Checkbox, Input, Switch } from "@/ui/controls"

type Category = {
  id: string
  name: string
  slug: string
  icon: string
  provider_types: string[]
  is_active: boolean
}

type ProviderType = { code: string; label: string }

export function AdminCategoriesPage() {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)
  const [name, setName] = useState("")
  const [icon, setIcon] = useState("")
  const [types, setTypes] = useState<string[]>(["catering"])
  const [active, setActive] = useState(true)

  const categories = useQuery({
    queryKey: ["platform-categories"],
    queryFn: () => api<Category[]>("/platform/service-categories"),
  })
  const providerTypes = useQuery({
    queryKey: ["platform-provider-types"],
    queryFn: () => api<ProviderType[]>("/platform/provider-types"),
  })

  function resetForm(row?: Category | null) {
    setEditing(row ?? null)
    setName(row?.name ?? "")
    setIcon(row?.icon ?? "")
    setTypes(row?.provider_types?.length ? [...row.provider_types] : ["catering"])
    setActive(row?.is_active ?? true)
    setOpen(true)
  }

  const save = useMutation({
    mutationFn: () => {
      const body = { name, icon, provider_types: types, is_active: active }
      if (editing) {
        return api(`/platform/service-categories/${editing.id}`, patchBody(body))
      }
      return api("/platform/service-categories", jsonBody(body))
    },
    onSuccess: async () => {
      setOpen(false)
      toast.success(editing ? "Categoría actualizada" : "Categoría creada")
      await client.invalidateQueries({ queryKey: ["platform-categories"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  const toggle = useMutation({
    mutationFn: (row: Category) =>
      api(`/platform/service-categories/${row.id}`, patchBody({ is_active: !row.is_active })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["platform-categories"] })
    },
    onError: (reason: Error) => toast.danger(reason.message),
  })

  return (
    <>
      <MasterTable
        crumbs={["Admin", "Categorías de Servicio"]}
        title="Categorías de Servicio"
        description="Catálogo global de categorías disponibles por giro de proveedor."
        rows={categories.data ?? []}
        searchText={(row) => `${row.name} ${row.slug}`}
        createLabel="Nueva categoría"
        onCreate={() => resetForm(null)}
        columns={[
          { key: "index", label: "#", render: () => null, exportValue: () => "" },
          {
            key: "name",
            label: "Nombre",
            render: (row) => (
              <div>
                <p className="text-base font-semibold text-white">{row.name}</p>
                <p className="text-sm text-zinc-400">{row.icon || "Sin ícono"}</p>
              </div>
            ),
            exportValue: (row) => row.name,
          },
          {
            key: "slug",
            label: "Slug",
            render: (row) => <span className="text-sm text-zinc-300">{row.slug}</span>,
            exportValue: (row) => row.slug,
          },
          {
            key: "giros",
            label: "Giros asociados",
            render: (row) => (
              <div className="flex flex-wrap gap-1">
                {row.provider_types.map((code) => (
                  <span
                    key={code}
                    className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300"
                  >
                    {(providerTypes.data ?? []).find((item) => item.code === code)?.label ?? code}
                  </span>
                ))}
              </div>
            ),
            exportValue: (row) => row.provider_types.join(", "),
          },
          {
            key: "status",
            label: "Estado",
            render: (row) => (
              <div className="flex items-center gap-2">
                <Switch
                  isSelected={row.is_active}
                  onValueChange={() => toggle.mutate(row)}
                  aria-label="Activa"
                />
                <StatusPill color={row.is_active ? "success" : "default"}>
                  {row.is_active ? "Activa" : "Inactiva"}
                </StatusPill>
              </div>
            ),
            exportValue: (row) => (row.is_active ? "Activa" : "Inactiva"),
          },
          {
            key: "actions",
            label: "Acciones",
            className: "text-right",
            render: (row) => (
              <RowActions
                summary={<p>{row.name}</p>}
                onEdit={() => resetForm(row)}
                onDelete={async () => {
                  await api(`/platform/service-categories/${row.id}`, { method: "DELETE" })
                  await client.invalidateQueries({ queryKey: ["platform-categories"] })
                }}
              />
            ),
          },
        ]}
      />

      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container>
          <Modal.Dialog className="max-h-[85vh] w-full max-w-[min(32rem,calc(100vw-2rem))] overflow-y-auto">
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{editing ? "Editar categoría" : "Nueva categoría"}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4">
              <Input label="Nombre" value={name} onValueChange={setName} />
              <Input label="Ícono" value={icon} onValueChange={setIcon} placeholder="ej. fire" />
              <div className="space-y-2">
                <p className="text-sm font-medium text-zinc-200">Giros</p>
                {(providerTypes.data ?? []).map((item) => (
                  <Checkbox
                    key={item.code}
                    isSelected={types.includes(item.code)}
                    onChange={(checked) =>
                      setTypes((current) =>
                        checked
                          ? [...current, item.code]
                          : current.filter((code) => code !== item.code),
                      )
                    }
                  >
                    {item.label}
                  </Checkbox>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-200">Activa</span>
                <Switch isSelected={active} onValueChange={setActive} />
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="light" onPress={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button
                className="bg-accent text-accent-foreground font-semibold"
                isLoading={save.isPending}
                onPress={() => save.mutate()}
              >
                Guardar
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  )
}
