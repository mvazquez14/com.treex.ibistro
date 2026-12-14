import { Button, Drawer } from "@heroui/react"
import { useState } from "react"

import {
  money,
  resolvePaymentSession,
  type Session,
  type SubscriptionStatus,
} from "@/api"

type Props = {
  session: Session
  membershipOverride?: {
    subscription_status?: SubscriptionStatus | string
    grace_days_remaining?: number
    past_due_amount?: string
    currency?: string
  } | null
}

function normalizeStatus(
  value: string | undefined | null,
): SubscriptionStatus | "active" {
  const raw = (value || "").toLowerCase()
  if (raw === "grace_period" || raw === "past_due") return "grace_period"
  if (raw === "suspended" || raw === "canceled" || raw === "unpaid" || raw === "cancelled") {
    return "suspended"
  }
  return "active"
}

export function ExpiredSubscriptionDrawer({ session, membershipOverride }: Props) {
  const [busy, setBusy] = useState(false)
  const status = normalizeStatus(
    membershipOverride?.subscription_status || session.subscription_status,
  )
  const isOpen = status === "grace_period" || status === "suspended"
  if (!isOpen) return null

  const graceDays =
    membershipOverride?.grace_days_remaining ?? session.grace_days_remaining ?? 0
  const amount = membershipOverride?.past_due_amount ?? session.past_due_amount ?? "0"
  const currency = membershipOverride?.currency ?? session.currency ?? "MXN"
  const backdrop = status === "grace_period" ? "transparent" : "blur"
  const title =
    status === "grace_period"
      ? `Saldo pendiente · quedan ${graceDays} días`
      : "Membresía suspendida"
  const body =
    status === "grace_period"
      ? `Hay un saldo pendiente de ${money(amount)}. Puedes seguir operando durante el período de gracia. Tu fecha de corte no cambia.`
      : `Actualiza tu método de pago para reactivar iBistro. Monto pendiente: ${money(amount)} (${currency}).`

  async function onPay() {
    setBusy(true)
    try {
      const returnUrl = new URL(window.location.href)
      returnUrl.searchParams.set("billing_sync", "1")
      const { url } = await resolvePaymentSession({
        app_slug: "ibistro",
        return_url: returnUrl.toString(),
      })
      window.location.assign(url)
    } catch {
      setBusy(false)
      if (session.billing_url) window.location.assign(session.billing_url)
    }
  }

  return (
    <Drawer>
      <Drawer.Backdrop
        isOpen
        isDismissable={false}
        isKeyboardDismissDisabled
        variant={backdrop}
        onOpenChange={() => undefined}
      >
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="border-t border-zinc-800 bg-[#111110] text-white">
            <Drawer.Header>
              <Drawer.Heading className="text-lg font-semibold text-white">
                {title}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body>
              <p className="text-sm text-zinc-300">{body}</p>
            </Drawer.Body>
            <Drawer.Footer>
              <Button
                className="w-full rounded-full bg-[#FACC15] font-semibold text-[#060604]"
                isDisabled={busy}
                onPress={onPay}
              >
                {busy ? "Abriendo Stripe…" : "Actualizar pago"}
              </Button>
            </Drawer.Footer>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  )
}
