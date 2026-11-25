"use client";

/**
 * Thin controlled wrapper around the shadcn/Base UI `Select` for use in forms
 * (react-hook-form `Controller`). Takes a flat `options` list and a string value, and
 * renders the selected option's label via Base UI's `items` mapping.
 */
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { SelectOption } from "@/types";

interface FormSelectProps {
  value: string | null | undefined;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function FormSelect({
  value,
  onChange,
  options,
  placeholder = "Select…",
  id,
  disabled,
  className,
}: FormSelectProps) {
  return (
    <Select
      items={options}
      value={value ?? null}
      onValueChange={(next) => onChange((next as string | null) ?? "")}
    >
      <SelectTrigger
        id={id}
        disabled={disabled}
        className={cn("h-10 w-full", className)}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={String(option.value)}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
