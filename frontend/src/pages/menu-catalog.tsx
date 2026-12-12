import { Cup, Plus } from "@gravity-ui/icons"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useMemo, useState } from "react"

import { api, money, patchBody } from "@/api"
import { RowActions } from "@/components/master/RowActions"
import {
  DataTableCard as MasterTable,
  LocalFormActions,
  SettingsField as FormRow,
  SettingsSection as FormSection,
  SettingsSectionForm as SettingsShell,
  StatusPill,
} from "@/components/ui-kit"
import { LogoDropZone } from "@/pages/onboarding-dropzone"
import { Button, Input, Switch, Textarea } from "@/ui/controls"

type Category = {
  id: string
  name: string
  description: string
  is_active: boolean
}

type ModifierOption = {
  id: string
  name: string
  price_delta: string | number
  is_available: boolean
}

type ModifierGroup = {
  id: string
  name: string
  description: string
  min_selections: number
  max_selections: number
  allow_option_quantity: boolean
  free_selections_limit: number
  is_active: boolean
  options: ModifierOption[]
}

type MenuItem = {
  id: string
  menu_category_id: string
  category_name: string
  name: string
  description: string
  photo_url: string | null
  base_price: string | number
  prep_time_minutes: number
  is_available: boolean
  is_featured: boolean
  display_order: number
  modifier_groups: ModifierGroup[]
}

type ItemForm = {
  menu_category_id: string
  name: string
  description: string
  photo_url: string
  base_price: string
  prep_time_minutes: number
  is_available: boolean
  is_featured: boolean
  display_order: number
  modifier_group_ids: string[]
}

const emptyItem: ItemForm = {
  menu_category_id: "",
  name: "",
  description: "",
  photo_url: "",
  base_price: "0",
  prep_time_minutes: 15,
  is_available: true,
  is_featured: false,
  display_order: 0,
  modifier_group_ids: [],
}

function toForm(row: MenuItem): ItemForm {
  return {
    menu_category_id: row.menu_category_id,
    name: row.name,
    description: row.description || "",
    photo_url: row.photo_url || "",
    base_price: String(row.base_price ?? "0"),
    prep_time_minutes: row.prep_time_minutes ?? 15,
    is_available: row.is_available,
    is_featured: row.is_featured,
    display_order: row.display_order ?? 0,
    modifier_group_ids: (row.modifier_groups || []).map((group) => group.id),
  }
}

export function MenuCatalogPage() {
  const client = useQueryClient()
  const categories = useQuery({
    queryKey: ["restaurant-menu-categories"],
    queryFn: () => api<Category[]>("/restaurant-menu/categories"),
  })
  const items = useQuery({
    queryKey: ["restaurant-menu-items"],
    queryFn: () => api<MenuItem[]>("/restaurant-menu/items"),
  })
  const modifiers = useQuery({
    queryKey: ["restaurant-menu-modifiers"],
    queryFn: () => api<ModifierGroup[]>("/restaurant-menu/modifier-groups"),
  })
  const [categoryFilter, setCategoryFilter] = useState("all")
  const [editing, setEditing] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<ItemForm>(emptyItem)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [categoryName, setCategoryName] = useState("")

  const rows = useMemo(() => {
    const all = items.data ?? []
    if (categoryFilter === "all") return all
    return all.filter((row) => row.menu_category_id === categoryFilter)
  }, [items.data, categoryFilter])

  const linkedGroups = useMemo(() => {
    const catalog = modifiers.data ?? []
    return form.modifier_group_ids
      .map((id) => catalog.find((group) => group.id === id))
      .filter(Boolean) as ModifierGroup[]
  }, [form.modifier_group_ids, modifiers.data])

  function closeForm() {
    setEditing(false)
    setEditingId(null)
    setForm(emptyItem)
    setPhotoFile(null)
  }

  function openCreate() {
    setEditingId(null)
    setPhotoFile(null)
    setForm({
      ...emptyItem,
      menu_category_id: categories.data?.[0]?.id ?? "",
    })
    setEditing(true)
  }

  function openEdit(row: MenuItem) {
    setEditingId(row.id)
    setPhotoFile(null)
    setForm(toForm(row))
    setEditing(true)
  }

  const saveCategory = useMutation({
    mutationFn: () =>
      api("/restaurant-menu/categories", {
        method: "POST",
        body: JSON.stringify({
          name: categoryName,
          description: "",
          display_order: 0,
          is_active: true,
        }),
      }),
    onSuccess: async () => {
      setCategoryName("")
      await client.invalidateQueries({ queryKey: ["restaurant-menu-categories"] })
    },
  })

  const saveItem = useMutation({
    mutationFn: async () => {
      let photoUrl = form.photo_url || null
      if (photoFile) {
        const body = new FormData()
        body.append("photo", photoFile)
        const uploaded = await api<{ url: string }>("/restaurant-menu/photos", {
          method: "POST",
          body,
        })
        photoUrl = uploaded.url
      }
      const payload = {
        menu_category_id: form.menu_category_id,
        name: form.name,
        description: form.description,
        photo_url: photoUrl,
        base_price: Number(form.base_price || 0),
        prep_time_minutes: form.prep_time_minutes,
        is_available: form.is_available,
        is_featured: form.is_featured,
        display_order: form.display_order,
      }
      let itemId = editingId
      if (editingId) {
        await api(`/restaurant-menu/items/${editingId}`, patchBody(payload))
      } else {
        const created = await api<MenuItem>("/restaurant-menu/items", {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            modifier_group_ids: form.modifier_group_ids,
          }),
        })
        itemId = created.id
      }
      if (editingId && itemId) {
        await api(`/restaurant-menu/items/${itemId}/modifier-groups`, {
          method: "PUT",
          body: JSON.stringify({ modifier_group_ids: form.modifier_group_ids }),
        })
      }
    },
    onSuccess: async () => {
      closeForm()
      await client.invalidateQueries({ queryKey: ["restaurant-menu-items"] })
      await client.invalidateQueries({ queryKey: ["restaurant-menu-modifiers"] })
    },
  })

  if (editing) {
    return (
      <SettingsShell
        title={editingId ? "Editar platillo" : "Nuevo platillo"}
        description="Vincula grupos del catálogo de variantes y extras."
        icon={<Cup width={22} height={22} />}
        onReset={() => {
          if (editingId) {
            const row = (items.data ?? []).find((item) => item.id === editingId)
            if (row) {
              setPhotoFile(null)
              setForm(toForm(row))
            }
            return
          }
          setPhotoFile(null)
          setForm({
            ...emptyItem,
            menu_category_id: categories.data?.[0]?.id ?? "",
          })
        }}
        action={
          <Button variant="flat" onPress={closeForm}>
            Cancelar
          </Button>
        }
      >
        <FormSection title="Platillo" description="Datos principales de la carta.">
          <FormRow label="Categoría">
            <select
              className="w-full rounded-xl border border-zinc-700 bg-background-tertiary px-3 py-3 text-base text-white"
              value={form.menu_category_id}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  menu_category_id: event.target.value,
                }))
              }
            >
              <option value="">Selecciona…</option>
              {(categories.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </FormRow>
          <FormRow label="Nombre">
            <Input
              hideLabel
              label="Nombre"
              value={form.name}
              onValueChange={(value) => setForm((current) => ({ ...current, name: value }))}
            />
          </FormRow>
          <FormRow label="Descripción">
            <Textarea
              value={form.description}
              onValueChange={(value) =>
                setForm((current) => ({ ...current, description: value }))
              }
            />
          </FormRow>
          <FormRow label="Foto">
            <LogoDropZone
              presentation="inline"
              heading="Suelta la foto del platillo"
              file={photoFile}
              previewUrl={form.photo_url || null}
              onFile={(file) => {
                setPhotoFile(file)
                if (!file) setForm((current) => ({ ...current, photo_url: "" }))
              }}
            />
          </FormRow>
          <FormRow label="Precio base">
            <Input
              hideLabel
              label="Precio"
              value={form.base_price}
              onValueChange={(value) =>
                setForm((current) => ({ ...current, base_price: value }))
              }
            />
          </FormRow>
          <FormRow label="Prep. (min)">
            <Input
              hideLabel
              label="Minutos"
              value={String(form.prep_time_minutes)}
              onValueChange={(value) =>
                setForm((current) => ({
                  ...current,
                  prep_time_minutes: Number(value || 15),
                }))
              }
            />
          </FormRow>
          <FormRow label="Disponible">
            <Switch
              isSelected={form.is_available}
              onValueChange={(value) =>
                setForm((current) => ({ ...current, is_available: value }))
              }
            />
          </FormRow>
          <FormRow label="Destacado">
            <Switch
              isSelected={form.is_featured}
              onValueChange={(value) =>
                setForm((current) => ({ ...current, is_featured: value }))
              }
            />
          </FormRow>
        </FormSection>

        <FormSection
          title="Variantes y Extras del Platillo"
          description="Vincula grupos existentes del catálogo. No se crean aquí."
        >
          <div className="space-y-4 sm:col-span-12">
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/menu-modifiers"
                className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-base font-semibold text-accent-foreground"
              >
                <Plus width={16} height={16} /> Crear nuevo grupo en catálogo
              </Link>
            </div>
            <div className="space-y-3">
              {(modifiers.data ?? [])
                .filter((group) => group.is_active)
                .map((group) => {
                  const checked = form.modifier_group_ids.includes(group.id)
                  return (
                    <label
                      key={group.id}
                      className="flex cursor-pointer gap-3 rounded-2xl border border-zinc-800/80 bg-background-tertiary p-4"
                    >
                      <input
                        type="checkbox"
                        className="mt-1 size-4 accent-accent"
                        checked={checked}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            modifier_group_ids: event.target.checked
                              ? [...current.modifier_group_ids, group.id]
                              : current.modifier_group_ids.filter((id) => id !== group.id),
                          }))
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-semibold text-white">{group.name}</p>
                        <p className="text-sm text-zinc-400">
                          {group.description ||
                            (group.min_selections > 0
                              ? `Obligatorio ${group.min_selections}–${group.max_selections}`
                              : `Opcional hasta ${group.max_selections}`)}
                        </p>
                        {checked ? (
                          <p className="mt-2 text-sm text-zinc-300">
                            {(group.options || [])
                              .map((option) =>
                                Number(option.price_delta) > 0
                                  ? `${option.name} (+${money(option.price_delta)})`
                                  : option.name,
                              )
                              .join(" · ") || "Sin opciones"}
                          </p>
                        ) : null}
                      </div>
                    </label>
                  )
                })}
              {(modifiers.data ?? []).filter((group) => group.is_active).length === 0 ? (
                <p className="text-sm text-zinc-400">
                  Aún no hay grupos activos. Crea el primero en Variantes y Extras.
                </p>
              ) : null}
            </div>
            {linkedGroups.length ? (
              <div className="rounded-2xl border border-zinc-800/80 p-4">
                <p className="text-sm font-medium text-zinc-200">Vista previa vinculada</p>
                <ul className="mt-2 space-y-1 text-sm text-zinc-400">
                  {linkedGroups.map((group) => (
                    <li key={group.id}>
                      {group.name}:{" "}
                      {(group.options || []).map((option) => option.name).join(", ") || "—"}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          <LocalFormActions
            saveLabel={editingId ? "Guardar cambios" : "Guardar platillo"}
            saving={saveItem.isPending}
            onCancel={closeForm}
            onSave={() => saveItem.mutateAsync()}
          />
        </FormSection>
      </SettingsShell>
    )
  }

  return (
    <div className="mx-auto w-[70%] space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-3">
        <h2 className="text-4xl font-semibold text-white">Categorías de carta</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={categoryFilter === "all" ? "solid" : "bordered"}
            className={
              categoryFilter === "all" ? "bg-accent text-accent-foreground font-semibold" : undefined
            }
            onPress={() => setCategoryFilter("all")}
          >
            Todas
          </Button>
          {(categories.data ?? []).map((category) => (
            <Button
              key={category.id}
              size="sm"
              variant={categoryFilter === category.id ? "solid" : "bordered"}
              className={
                categoryFilter === category.id
                  ? "bg-accent text-accent-foreground font-semibold"
                  : undefined
              }
              onPress={() => setCategoryFilter(category.id)}
            >
              {category.name}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            hideLabel
            label="Nueva categoría"
            className="sm:w-72"
            value={categoryName}
            onValueChange={setCategoryName}
            placeholder="Agregar categoría rápida…"
          />
          <Button
            variant="bordered"
            isLoading={saveCategory.isPending || !categoryName.trim()}
            onPress={() => {
              if (categoryName.trim()) saveCategory.mutate()
            }}
          >
            Agregar
          </Button>
        </div>
      </div>

      <MasterTable
        boxed={false}
        crumbs={["Dashboard", "Menú y Carta"]}
        title="Platillos"
        description="Carta digital del restaurante con variantes reutilizables."
        rows={rows}
        searchText={(row) => `${row.name} ${row.category_name} ${row.description}`}
        extra={
          <Button
            className="rounded-full bg-accent text-accent-foreground font-semibold"
            onPress={openCreate}
          >
            <Plus width={16} height={16} /> Nuevo platillo
          </Button>
        }
        columns={[
          {
            key: "name",
            label: "Platillo",
            render: (row) => (
              <div className="flex items-center gap-3">
                {row.photo_url ? (
                  <img
                    alt=""
                    src={row.photo_url}
                    className="size-12 rounded-xl object-cover"
                  />
                ) : (
                  <div className="grid size-12 place-items-center rounded-xl bg-zinc-800 text-xs text-zinc-500">
                    —
                  </div>
                )}
                <div>
                  <p className="text-base font-semibold text-white">{row.name}</p>
                  <p className="text-sm text-zinc-400">{row.category_name || "Sin categoría"}</p>
                </div>
              </div>
            ),
          },
          {
            key: "price",
            label: "Precio",
            render: (row) => (
              <span className="tabular-nums text-white">{money(row.base_price)}</span>
            ),
          },
          {
            key: "mods",
            label: "Variantes",
            render: (row) => (
              <span className="text-sm text-zinc-300">
                {row.modifier_groups?.length ?? 0} grupos
              </span>
            ),
          },
          {
            key: "active",
            label: "Disponible",
            render: (row) => (
              <div className="flex items-center gap-2">
                <Switch
                  size="sm"
                  isSelected={row.is_available}
                  onValueChange={(value) => {
                    void api(
                      `/restaurant-menu/items/${row.id}/availability`,
                      patchBody({ is_available: value }),
                    ).then(() =>
                      client.invalidateQueries({ queryKey: ["restaurant-menu-items"] }),
                    )
                  }}
                />
                <StatusPill color={row.is_available ? "success" : "warning"}>
                  {row.is_available ? "Disponible" : "Agotado"}
                </StatusPill>
              </div>
            ),
          },
          {
            key: "actions",
            label: "Acciones",
            className: "text-right",
            render: (row) => (
              <RowActions
                summary={<p>{row.name}</p>}
                onEdit={() => openEdit(row)}
                onDelete={async () => {
                  await api(`/restaurant-menu/items/${row.id}`, { method: "DELETE" })
                  await client.invalidateQueries({ queryKey: ["restaurant-menu-items"] })
                }}
              />
            ),
          },
        ]}
      />
    </div>
  )
}
