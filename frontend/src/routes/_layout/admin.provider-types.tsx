import { createFileRoute } from "@tanstack/react-router"

import { AdminProviderTypesPage } from "@/pages/admin/provider-types"

export const Route = createFileRoute("/_layout/admin/provider-types")({
  component: AdminProviderTypesPage,
})
