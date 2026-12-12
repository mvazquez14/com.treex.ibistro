import { createFileRoute } from "@tanstack/react-router"

import { MenuCategoriesPage } from "@/pages/menu-categories"

export const Route = createFileRoute("/_layout/carta-categories")({
  component: MenuCategoriesPage,
})
