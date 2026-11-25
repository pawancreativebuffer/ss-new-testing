"use client";

/**
 * A phone number, asked for the way the app asks for it.
 *
 * The brackets and the dash appear as soon as they have something to hold, so
 * the field is never briefly wrong on the way to being right, and anything
 * typed past the tenth digit is dropped — a number that cannot be valid should
 * not be possible to enter. Every screen that asks for a number uses this one,
 * so Login, a parent's contact and a staff profile cannot drift into three
 * different ideas of what a phone number looks like.
 */
import { forwardRef, type ComponentProps } from "react";

import {
  formatUsPhoneInput,
  PHONE_MAX_LENGTH,
  PHONE_PLACEHOLDER,
} from "@/lib/format";
import { Input } from "@/components/ui/input";

export const PhoneInput = forwardRef<
  HTMLInputElement,
  Omit<ComponentProps<typeof Input>, "onChange" | "value" | "type"> & {
    value?: string | null;
    /** Receives the formatted number, e.g. `(305) 915-1525`. */
    onChange?: (value: string) => void;
  }
>(function PhoneInput({ value, onChange, ...props }, ref) {
  return (
    <Input
      ref={ref}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      maxLength={PHONE_MAX_LENGTH}
      placeholder={PHONE_PLACEHOLDER}
      {...props}
      value={formatUsPhoneInput(value ?? "")}
      onChange={(event) => onChange?.(formatUsPhoneInput(event.target.value))}
    />
  );
});
