"use client";

/**
 * Phone + OTP login (no password), matching the legacy SuperSchool flow.
 * Step 1: enter phone → send code. Step 2: enter the 6-digit code → verify & sign in.
 * On success the server action sets the session cookie and redirects.
 */
import { useEffect, useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Loader2, Smartphone } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { OtpBoxes, PhoneInput } from "@/shared/ui";
import { sendOtpAction, verifyOtpAction } from "@/features/auth/actions";
import { otpSendSchema, otpVerifySchema } from "@/features/auth/schemas";

type WebSurface = "school-admin" | "user";

/** Matches the server-side `RESEND_COOLDOWN_MS` (60s) in `otp.service.ts`. */
const RESEND_COOLDOWN_SECONDS = 60;

interface LoginFormProps {
  surface: WebSurface;
  title?: string;
  description?: string;
}

export function LoginForm({
  surface,
  title = "Sign in",
  description = "We'll text you a verification code.",
}: LoginFormProps) {
  /* `phone` is which step we are on; `lastPhone` is what was typed, kept so
     "Change number" hands the field back with the number still in it rather
     than an empty box to retype. */
  const [phone, setPhone] = useState<string | null>(null);
  const [lastPhone, setLastPhone] = useState("");
  /* Survives the step change, so going back to correct a digit does not quietly
     untick it. */
  const [remember, setRemember] = useState(false);

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="items-center text-center">
        <div className="mx-auto mb-2 flex size-11 items-center justify-center rounded-card-sm bg-primary/10 text-primary">
          <Smartphone className="size-5" />
        </div>
        <CardTitle className="text-xl">{title}</CardTitle>
        {/* `whitespace-pre-line` so a caller can break the line where it reads
            best, the way the phone app breaks its own. */}
        <CardDescription className="whitespace-pre-line">
          {phone ? `Enter the code sent to ${phone}` : description}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {phone ? (
          <VerifyStep
            surface={surface}
            phone={phone}
            remember={remember}
            onBack={() => setPhone(null)}
          />
        ) : (
          <PhoneStep
            surface={surface}
            initialPhone={lastPhone}
            remember={remember}
            onRememberChange={setRemember}
            onSent={(value) => {
              setLastPhone(value);
              setPhone(value);
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}

function PhoneStep({
  surface,
  initialPhone,
  remember,
  onRememberChange,
  onSent,
}: {
  surface: WebSurface;
  /** What was typed last time, when coming back from the code screen. */
  initialPhone: string;
  /** Ticked here, used on the code screen — that is where the session begins. */
  remember: boolean;
  onRememberChange: (value: boolean) => void;
  onSent: (phone: string) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(otpSendSchema),
    defaultValues: { phone: initialPhone },
  });

  const phoneField = register("phone");
  const phoneValue = watch("phone");

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await sendOtpAction(surface, values);
      if (result?.error) {
        toast.error(result.error);
        return;
      }
      toast.success("Verification code sent.");
      onSent(values.phone);
    });
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="phone">Phone number</Label>
        <div className="relative">
          <PhoneInput
            id="phone"
            {...phoneField}
            value={phoneValue}
            onChange={(value) =>
              setValue("phone", value, { shouldValidate: !!errors.phone })
            }
            aria-invalid={!!errors.phone}
            /* No example number in the box: on a sign-in screen a greyed-out
               `(999) 999-9999` reads as a number somebody already typed. */
            placeholder="Enter your registered phone number"
            autoFocus
          />
        </div>
        {errors.phone ? (
          <p className="text-xs text-destructive">{errors.phone.message}</p>
        ) : null}
      </div>

      {/* Under the number, where the decision belongs: it is about this phone
          and this browser, and it is made before the code is even sent. */}
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        {/* The plain input the rest of the product uses; there is no Checkbox
            component here to reach for. */}
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={remember}
          onChange={(e) => onRememberChange(e.target.checked)}
        />
        <span className="text-muted-foreground">
          Remember this device for 60 days
        </span>
      </label>

      <Button type="submit" className="w-full" disabled={isPending}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : "Send OTP"}
      </Button>
    </form>
  );
}

function VerifyStep({
  surface,
  phone,
  remember,
  onBack,
}: {
  surface: WebSurface;
  phone: string;
  /** Chosen on the previous screen; this is the request that acts on it. */
  remember: boolean;
  onBack: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [isResending, startResend] = useTransition();
  // Seconds left before "Resend code" is allowed again — starts on mount (a code was
  // just sent) and resets after each successful resend, mirroring the server cooldown.
  const [secondsLeft, setSecondsLeft] = useState(RESEND_COOLDOWN_SECONDS);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(otpVerifySchema),
    defaultValues: { phone, code: "", remember },
  });

  const canResend = secondsLeft <= 0;

  useEffect(() => {
    if (canResend) return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [canResend]);

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await verifyOtpAction(surface, { ...values, remember });
      // On success the action redirects; only failures return here.
      if (result?.error) toast.error(result.error);
    });
  });

  const onResend = () => {
    startResend(async () => {
      const result = await sendOtpAction(surface, { phone });
      if (result?.error) {
        toast.error(result.error);
        return;
      }
      setSecondsLeft(RESEND_COOLDOWN_SECONDS);
      toast.success("A new code has been sent.");
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" {...register("phone")} />
      <div className="space-y-2">
        <Label htmlFor="code">Verification code</Label>
        <Controller
          control={control}
          name="code"
          render={({ field }) => (
            <OtpBoxes
              value={field.value ?? ""}
              onChange={field.onChange}
              /* The sixth digit is the whole decision — signing in follows it
                 without a second press, as it does on the phone. */
              onComplete={() => void onSubmit()}
              disabled={isPending}
              invalid={!!errors.code}
              autoFocus
            />
          )}
        />
        {errors.code ? (
          <p className="text-xs text-destructive">{errors.code.message}</p>
        ) : null}
      </div>
      <Button type="submit" className="w-full" disabled={isPending}>
        {isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          "Verify & sign in"
        )}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onBack}
          disabled={isPending}
        >
          <ArrowLeft className="mr-1 size-4" /> Change number
        </Button>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={onResend}
          disabled={isResending || isPending || !canResend}
        >
          {canResend ? "Resend code" : `Resend code in ${secondsLeft}s`}
        </Button>
      </div>
    </form>
  );
}
