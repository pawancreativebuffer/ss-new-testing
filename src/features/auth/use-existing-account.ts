"use client";

/**
 * "Does the school already know this person?", asked from a form.
 *
 * A guardian being added may already be on the payroll, and a new member of
 * staff may already have children on the roll. Either way the school ends up
 * holding two records of one person, and until now nothing said so while the
 * second one was being typed in.
 *
 * It asks as the number is typed, not on save: the point is to be told before
 * the record exists, and a statement that arrives after the save is a statement
 * about something already done. Nothing is blocked either way — the answer is a
 * sentence under the field.
 *
 * The question is only asked once there is a whole number to ask about, and the
 * answer is cached under it, so going back and forth over the field does not ask
 * again (AGENTS.md: never overload the server).
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { existingAccountAction } from "./actions";
import {
  phoneKey,
  type AccountSide,
  type ExistingAccount,
} from "./lib/account-match";

/** Long enough that typing a number is one question, short enough to feel live. */
const SETTLE_MS = 400;

export function useExistingAccount(
  /** Which kind of record is being added — the answer comes from the other side. */
  adding: AccountSide,
  phone: string | null | undefined,
  email?: string | null,
): ExistingAccount | null {
  const digits = phoneKey(phone);
  const ready = digits.length === 10;

  /* The number as it settles, so a half-typed one is never asked about. */
  const [settled, setSettled] = useState(ready ? digits : "");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(ready ? digits : ""), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [digits, ready]);

  const trimmedEmail = email?.trim().toLowerCase() ?? "";
  const { data } = useQuery({
    queryKey: ["existing-account", adding, settled, trimmedEmail],
    queryFn: () =>
      existingAccountAction({
        adding,
        phone: settled,
        ...(trimmedEmail ? { email: trimmedEmail } : {}),
      }),
    enabled: settled.length === 10,
    /* Who works here does not change while a form is open. */
    staleTime: 5 * 60 * 1000,
  });

  return data ?? null;
}
