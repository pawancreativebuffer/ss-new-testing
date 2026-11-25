"use client";

/**
 * The code, in six boxes.
 *
 * The same shape the phone shows: a digit a box, the caret walking forward on
 * its own, backspace stepping back through the empties, and a paste (or the
 * browser's own SMS autofill) filling the row in one go. When the sixth digit
 * lands the form submits itself — there is nothing left to decide, and a button
 * pressed after the fact only adds a step.
 */
import { useCallback, useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export function OtpBoxes({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  invalid = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (code: string) => void;
  /** Called the moment the last box is filled. */
  onComplete?: (code: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const focusAt = useCallback(
    (index: number) => {
      if (index >= 0 && index < length) boxes.current[index]?.focus();
    },
    [length],
  );

  useEffect(() => {
    if (autoFocus) focusAt(0);
  }, [autoFocus, focusAt]);

  const commit = (next: string) => {
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };

  const handleChange = (index: number, text: string) => {
    const digits = text.replace(/\D/g, "");
    if (!digits) {
      /* A cleared box is a cleared digit, not a shifted row. */
      const chars = value.padEnd(length, " ").split("");
      chars[index] = " ";
      commit(chars.join("").trimEnd());
      return;
    }

    /* More than one digit is a paste or an autofill — take the whole thing. */
    if (digits.length > 1) {
      const next = (value.slice(0, index) + digits).slice(0, length);
      commit(next);
      focusAt(Math.min(next.length, length - 1));
      return;
    }

    const chars = value.padEnd(length, " ").split("");
    chars[index] = digits;
    commit(chars.join("").trimEnd());
    focusAt(index + 1);
  };

  const handleKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Backspace" && !value[index]) {
      /* Backspace on an empty box steps back and clears that one, otherwise
         the caret sits there with nothing to delete. */
      event.preventDefault();
      const prev = index - 1;
      if (prev < 0) return;
      const chars = value.padEnd(length, " ").split("");
      chars[prev] = " ";
      onChange(chars.join("").trimEnd());
      focusAt(prev);
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusAt(index - 1);
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusAt(index + 1);
    }
  };

  return (
    <div className="flex gap-2">
      {Array.from({ length }).map((_, index) => (
        <input
          key={index}
          ref={(el) => {
            boxes.current[index] = el;
          }}
          value={value[index] ?? ""}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onFocus={(e) => e.target.select()}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${index + 1}`}
          className={cn(
            "h-12 w-full min-w-0 rounded-control border bg-muted text-center text-lg font-bold text-foreground transition-colors",
            "focus:border-primary focus:bg-card focus:outline-none",
            invalid ? "border-destructive" : "border-transparent",
            disabled && "opacity-60",
          )}
        />
      ))}
    </div>
  );
}
