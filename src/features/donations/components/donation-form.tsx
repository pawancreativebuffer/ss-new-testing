"use client";

/**
 * Public donation form (legacy `donate-form`). Collects the amount + optional dedication, then
 * hands off to Stripe Checkout (hosted) via `startDonationAction`, which returns the redirect
 * URL. Card details are entered on Stripe's page — never on ours.
 */
import { useState, useTransition, type ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useOnce } from "@/shared/ui";

import { startDonationAction } from "../actions";
import {
  DEDICATION_TYPES,
  DONATION_PRESETS,
  type DedicationType,
} from "../types";

interface DedicationFields {
  dedicatees_name: string;
  dedicatees_email: string;
  recipient_email: string;
}

export function DonationForm() {
  const [amount, setAmount] = useState<string>("");
  const [anonymous, setAnonymous] = useState(false);
  const [dedicate, setDedicate] = useState(false);
  const [donateType, setDonateType] = useState<DedicationType>(
    DEDICATION_TYPES[0],
  );
  const [amountError, setAmountError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  /*
   * Handed over to the payment page.
   *
   * The browser goes on showing this form for as long as it takes to fetch
   * Stripe's page, and by then the transition has finished and its pending flag
   * has dropped — so the button came back to life and a donor who saw nothing
   * happen and pressed it again started a second checkout. After the hand-off
   * this form is on its way out; it stays shut.
   */
  const [handedOff, setHandedOff] = useState(false);
  const form = useForm<DedicationFields>({
    defaultValues: {
      dedicatees_name: "",
      dedicatees_email: "",
      recipient_email: "",
    },
  });

  const numericAmount = Number(amount);
  const presetActive = (preset: number) =>
    amount !== "" && numericAmount === preset;

  const submit = form.handleSubmit((values) => {
    setAmountError(null);
    if (!amount || Number.isNaN(numericAmount) || numericAmount < 1) {
      setAmountError("Enter a donation amount of at least $1.");
      return;
    }
    const payload = {
      amount: numericAmount,
      anonymous,
      donate_type: dedicate ? donateType : undefined,
      dedicatees_name: dedicate ? values.dedicatees_name : undefined,
      dedicatees_email: dedicate ? values.dedicatees_email : undefined,
      recipient_email: dedicate ? values.recipient_email : undefined,
    };

    startTransition(async () => {
      const res = await startDonationAction(payload);
      if (res.ok) {
        // Hand off to Stripe's hosted checkout page.
        setHandedOff(true);
        window.location.href = res.url;
        return;
      }
      toast.error(res.error);
      if (res.fieldErrors) {
        if (res.fieldErrors.amount) setAmountError(res.fieldErrors.amount);
        for (const f of [
          "dedicatees_name",
          "dedicatees_email",
          "recipient_email",
        ] as const) {
          if (res.fieldErrors[f]) {
            form.setError(f, { message: res.fieldErrors[f] });
          }
        }
      }
    });
  });

  /* `handleSubmit` validates before it hands the values over, and that wait is
     a moment in which nothing is pending yet and the button still looks
     pressable. The latch is true the instant the first press is handled. */
  const [onSubmit, isSubmitting] = useOnce(submit);
  const busy = isPending || isSubmitting || handedOff;

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>Make a donation</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-6">
          <div className="space-y-2">
            <Label>Choose an amount</Label>
            <div className="grid grid-cols-4 gap-2">
              {DONATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setAmount(String(preset));
                    setAmountError(null);
                  }}
                  className={cn(
                    "rounded-md border px-3 py-2 text-sm font-medium transition-colors",
                    presetActive(preset)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "hover:bg-muted",
                  )}
                >
                  {formatCurrency(preset)}
                </button>
              ))}
            </div>
            <div className="pt-1">
              <Label htmlFor="amount" className="text-xs text-muted-foreground">
                Or enter a custom amount (USD)
              </Label>
              <Input
                id="amount"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                aria-invalid={!!amountError}
                onChange={(e) => {
                  setAmount(e.target.value.replace(/[^0-9.]/g, ""));
                  setAmountError(null);
                }}
              />
              {amountError ? (
                <p className="mt-1 text-xs text-destructive">{amountError}</p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <div className="text-sm font-medium">Donate anonymously</div>
              <div className="text-xs text-muted-foreground">
                Hide my name from public donor listings.
              </div>
            </div>
            <Switch checked={anonymous} onCheckedChange={setAnonymous} />
          </div>

          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium">
                  Dedicate this donation
                </div>
                <div className="text-xs text-muted-foreground">
                  In honor or in memory of someone.
                </div>
              </div>
              <Switch checked={dedicate} onCheckedChange={setDedicate} />
            </div>

            {dedicate ? (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {DEDICATION_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDonateType(t)}
                      className={cn(
                        "rounded-md border px-3 py-2 text-sm transition-colors",
                        donateType === t
                          ? "border-primary bg-primary/10 font-medium"
                          : "hover:bg-muted",
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <Field
                  id="dedicatees_name"
                  label="Dedicatee's name"
                  error={form.formState.errors.dedicatees_name?.message}
                  {...form.register("dedicatees_name")}
                />
                <Field
                  id="dedicatees_email"
                  label="Dedicatee's email (optional)"
                  type="email"
                  error={form.formState.errors.dedicatees_email?.message}
                  {...form.register("dedicatees_email")}
                />
                <Field
                  id="recipient_email"
                  label="Notify someone about this gift (optional)"
                  type="email"
                  error={form.formState.errors.recipient_email?.message}
                  {...form.register("recipient_email")}
                />
              </div>
            ) : null}
          </div>

          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Continue to payment
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            You&apos;ll be redirected to our secure payment partner to complete
            your gift.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

const Field = function Field({
  id,
  label,
  error,
  type = "text",
  ...rest
}: ComponentProps<typeof Input> & { label: string; error?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} aria-invalid={!!error} {...rest} />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
};
