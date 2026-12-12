import { InputGroup, Label, ListBox, Select, TextField } from "@heroui/react"
import { useMemo } from "react"
import {
  defaultCountries,
  FlagImage,
  parseCountry,
  usePhoneInput,
  type CountryIso2,
} from "react-international-phone"

import { normalizePhoneE164 } from "@/lib/phone"

type PhoneFieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  isDisabled?: boolean
  hideLabel?: boolean
}

export function PhoneField({
  label,
  value,
  onChange,
  onBlur,
  isDisabled = false,
  hideLabel = false,
}: PhoneFieldProps) {
  const countries = useMemo(
    () => defaultCountries.map((country) => parseCountry(country)),
    [],
  )

  const { country, setCountry, inputValue, handlePhoneValueChange, phone } = usePhoneInput({
    defaultCountry: "mx",
    value,
    disableDialCodeAndPrefix: true,
    onChange: (data) => {
      onChange(normalizePhoneE164(data.phone))
    },
  })

  function handleBlur() {
    const normalized = normalizePhoneE164(phone || value)
    if (normalized !== value) onChange(normalized)
    onBlur?.()
  }

  return (
    <TextField fullWidth variant="secondary" isDisabled={isDisabled}>
      {hideLabel ? null : <Label>{label}</Label>}
      <div className="flex w-full gap-2">
        <Select
          aria-label="Código de país"
          className="w-[7.25rem] shrink-0"
          variant="secondary"
          value={country.iso2}
          isDisabled={isDisabled}
          onChange={(selected) => {
            if (selected) setCountry(String(selected) as CountryIso2, { focusOnInput: true })
          }}
        >
          <Select.Trigger>
            <span className="flex items-center gap-1.5">
              <FlagImage iso2={country.iso2} size="1.25rem" />
              <span className="text-sm">+{country.dialCode}</span>
            </span>
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {countries.map((item) => (
                <ListBox.Item
                  key={item.iso2}
                  id={item.iso2}
                  textValue={`${item.name} +${item.dialCode}`}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <FlagImage iso2={item.iso2} size="1.25rem" />
                    <span className="truncate">{item.name}</span>
                    <span className="ms-auto text-zinc-400">+{item.dialCode}</span>
                  </span>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <InputGroup fullWidth variant="secondary" className="min-w-0 flex-1">
          <InputGroup.Input
            value={inputValue}
            onChange={handlePhoneValueChange}
            onBlur={handleBlur}
            placeholder="Número"
            inputMode="tel"
            disabled={isDisabled}
            aria-label={label}
          />
        </InputGroup>
      </div>
    </TextField>
  )
}
