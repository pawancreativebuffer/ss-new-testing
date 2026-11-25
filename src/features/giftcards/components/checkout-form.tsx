"use client";

/**
 * Gift-card checkout (legacy `checkout` + `pledgeCard`). Reads the single cart item from the
 * cart store, collects the donor's details, and records a pledge order. The amount mirrors the
 * legacy `taxPrice` (unit price + 10%); choosing "donate the full price" waives the discount.
 */
import { useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  Controller,
  useForm,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { money, taxPrice } from "@/lib/pricing";
import { useCartStore } from "@/stores/cart-store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PhoneInput } from "@/shared/ui";

import { createPledgeAction } from "../actions";
import { pledgeSchema } from "../schemas";

/** Client-only flag (avoids a hydration mismatch from the persisted cart) — no setState-in-effect. */
const emptySubscribe = () => () => {};
function useHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

interface FormValues {
  name: string;
  phone: string;
  email: string;
  child_name: string;
}

function Field({
  form,
  name,
  label,
  type = "text",
  phone,
}: {
  form: UseFormReturn<FormValues>;
  name: keyof FormValues;
  label: string;
  /** Ask for it the way every phone field does. */
  phone?: boolean;
  type?: string;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      {phone ? (
        <Controller
          control={form.control}
          name={name}
          render={({ field }) => (
            <PhoneInput
              id={name}
              value={field.value as string}
              onChange={field.onChange}
              aria-invalid={!!error}
            />
          )}
        />
      ) : (
        <Input
          id={name}
          type={type}
          aria-invalid={!!error}
          {...form.register(name)}
        />
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function CheckoutForm() {
  const router = useRouter();
  const item = useCartStore((s) => s.item);
  const clear = useCartStore((s) => s.clear);
  const [donateFull, setDonateFull] = useState(false);
  const [isPending, startTransition] = useTransition();
  const hydrated = useHydrated();
  const form = useForm<FormValues>({
    defaultValues: { name: "", phone: "", email: "", child_name: "" },
  });

  if (!hydrated) return null;

  if (!item) {
    return (
      <div className="rounded-lg border bg-muted/30 p-10 text-center">
        <p className="text-muted-foreground">Your cart is empty.</p>
        <Button
          className="mt-4"
          render={<Link href={ROUTES.public.giftCards} />}
        >
          Browse gift cards
        </Button>
      </div>
    );
  }

  const pledgeAmount = money(taxPrice(item.price));

  const onSubmit = form.handleSubmit((values) => {
    const payload = {
      gift_card_id: item.id,
      quantity: item.quantity,
      name: values.name,
      phone: values.phone,
      email: values.email,
      child_name: values.child_name,
      accept_discount: donateFull ? 1 : 0,
      delivery_option: item.delivery_option,
      delivery_mode: item.delivery_mode,
    };
    const parsed = pledgeSchema.safeParse(payload);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const key = i.path.join(".");
        if (key in values)
          form.setError(key as FieldPath<FormValues>, { message: i.message });
      }
      return;
    }
    startTransition(async () => {
      const res = await createPledgeAction(payload);
      if (res.ok) {
        clear();
        router.push(ROUTES.public.pledgeThankYou(res.id));
      } else {
        toast.error(res.error);
        if (res.fieldErrors)
          for (const [path, message] of Object.entries(res.fieldErrors))
            if (path in values)
              form.setError(path as FieldPath<FormValues>, { message });
      }
    });
  });

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
      <form onSubmit={onSubmit} className="space-y-5">
        <h2 className="text-lg font-medium">Your details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field form={form} name="name" label="Your name" />
          <Field form={form} name="email" label="Email" type="email" />
          <Field form={form} name="phone" label="Phone" phone />
          <Field form={form} name="child_name" label="Child's name" />
        </div>

        <div className="flex items-center justify-between rounded-lg border p-4">
          <div>
            <div className="text-sm font-medium">Donate the full price</div>
            <div className="text-xs text-muted-foreground">
              Waive the {item.discount}% discount and donate the full amount.
            </div>
          </div>
          <Switch checked={donateFull} onCheckedChange={setDonateFull} />
        </div>

        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Place pledge
        </Button>
      </form>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Order summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Card</span>
            <span className="text-right font-medium">{item.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Quantity</span>
            <span>{item.quantity}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Unit price</span>
            <span>{formatCurrency(item.price)}</span>
          </div>
          <div className="flex justify-between border-t pt-3 text-base font-semibold">
            <span>Pledge total (incl. 10% tax)</span>
            <span>{formatCurrency(pledgeAmount)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
