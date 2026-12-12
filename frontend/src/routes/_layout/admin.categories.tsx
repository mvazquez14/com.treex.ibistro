import { createFileRoute } from "@tanstack/react-router"

import { AdminCategoriesPage } from "@/pages/admin/categories"

export const Route = createFileRoute("/_layout/admin/categories")({
  component: AdminCategoriesPage,
})
