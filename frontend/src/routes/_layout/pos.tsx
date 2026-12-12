import { createFileRoute } from "@tanstack/react-router"

import { PosPage } from "@/pages/operations"
import { RestaurantPosPage } from "@/pages/restaurant-pos"

export const Route = createFileRoute("/_layout/pos")({
  component: function PosRoute() {
    const { session } = Route.useRouteContext()
    const types = session.provider_types || [session.provider_type || "catering"]
    if (types.includes("restaurant")) {
      return <RestaurantPosPage />
    }
    return <PosPage />
  },
})
