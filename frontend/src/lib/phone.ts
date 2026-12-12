export const E164_PHONE_PATTERN = /^\+[1-9]\d{7,14}$/

export function normalizePhoneE164(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return trimmed
  if (trimmed.startsWith("+")) return trimmed.replace(/\s/g, "")
  const digits = trimmed.replace(/\D/g, "")
  return digits ? `+${digits}` : trimmed
}

export function isValidPhoneE164(value: string): boolean {
  return E164_PHONE_PATTERN.test(normalizePhoneE164(value))
}
