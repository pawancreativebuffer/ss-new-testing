"use client";

/**
 * Public summer-camp registration form (legacy `Api\CampController@summerRegistration`). Mirrors
 * the `camp_registrations` fields, grouped into sections. On submit it persists the registration
 * and redirects to Stripe Checkout for the flat camp fee.
 */
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import {
  Controller,
  useForm,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { CAMP_FEE, CAMP_SESSIONS, CAMP_TSHIRT_SIZES } from "@/config/constants";
import { formatCurrency } from "@/lib/format";
import { todayISO } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PhoneInput, useOnce } from "@/shared/ui";

import { registerCampAction } from "../actions";
import { campRegistrationSchema } from "../schemas";

interface FormValues {
  student_name: string;
  student_dob: string;
  school_name: string;
  tshirt: string;
  address: string;
  parent_name: string;
  email: string;
  phone: string;
  best_way_to_contact: string;
  emergency_contact_name1: string;
  emergency_relationship1: string;
  emergency_phone1: string;
  emergency_contact_name2: string;
  emergency_relationship2: string;
  emergency_phone2: string;
  safety_info: string;
  medical_conditions: string;
  regular_medications: string;
  behavioral_or_emotional: string;
  sensory_aversions: string;
  child_reinforcers: string;
  special_diet: string;
  goals_description: string;
  about_super_student: string;
  sunscreen: string;
  goal_1: string;
  goal_2: string;
  goal_3: string;
  goal_4: string;
  important_name: string;
  important_date: string;
  photograph_release: string;
  sessions: string[];
}

const EMPTY: FormValues = {
  student_name: "",
  student_dob: "",
  school_name: "",
  tshirt: "",
  address: "",
  parent_name: "",
  email: "",
  phone: "",
  best_way_to_contact: "",
  emergency_contact_name1: "",
  emergency_relationship1: "",
  emergency_phone1: "",
  emergency_contact_name2: "",
  emergency_relationship2: "",
  emergency_phone2: "",
  safety_info: "",
  medical_conditions: "",
  regular_medications: "",
  behavioral_or_emotional: "",
  sensory_aversions: "",
  child_reinforcers: "",
  special_diet: "",
  goals_description: "",
  about_super_student: "",
  sunscreen: "",
  goal_1: "",
  goal_2: "",
  goal_3: "",
  goal_4: "",
  important_name: "",
  important_date: "",
  photograph_release: "0",
  sessions: [],
};

function Field({
  form,
  name,
  label,
  type = "text",
  phone,
  min,
  max,
}: {
  form: UseFormReturn<FormValues>;
  name: keyof FormValues;
  label: string;
  /** Ask for it the way every phone field does. */
  phone?: boolean;
  type?: string;
  /** Range for a date field — a birth date stops at today. */
  min?: string;
  max?: string;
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
          min={min}
          max={max}
          aria-invalid={!!error}
          {...form.register(name)}
        />
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function TextField({
  form,
  name,
  label,
}: {
  form: UseFormReturn<FormValues>;
  name: keyof FormValues;
  label: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Textarea id={name} rows={3} {...form.register(name)} />
    </div>
  );
}

export function CampRegistrationForm() {
  const [isPending, startTransition] = useTransition();
  /*
   * Handed over to the payment page.
   *
   * The registration is written before Stripe is asked for a checkout page, and
   * the browser goes on showing this form for as long as it takes to fetch
   * that page — by which time the transition has finished and its pending flag
   * has dropped. So the button came back to life over a child who is already
   * registered, and a parent who saw nothing happen and pressed it again was
   * registered twice. After the hand-off this form is on its way out; it stays
   * shut.
   */
  const [handedOff, setHandedOff] = useState(false);
  const form = useForm<FormValues>({ defaultValues: EMPTY });
  const sessionsError = form.formState.errors.sessions?.message as
    | string
    | undefined;

  const submit = form.handleSubmit((values) => {
    const parsed = campRegistrationSchema.safeParse(values);
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const key = i.path.map(String).join(".");
        form.setError(key as FieldPath<FormValues>, { message: i.message });
      }
      return;
    }
    startTransition(async () => {
      const res = await registerCampAction(values);
      if (res.ok) {
        setHandedOff(true);
        window.location.href = res.url;
        return;
      }
      toast.error(res.error);
      if (res.fieldErrors)
        for (const [path, message] of Object.entries(res.fieldErrors))
          form.setError(path as FieldPath<FormValues>, { message });
    });
  });

  /* `handleSubmit` validates before it hands the values over, and that wait is
     a moment in which nothing is pending yet and the button still looks
     pressable. The latch is true the instant the first press is handled. */
  const [onSubmit, isSubmitting] = useOnce(submit);
  const busy = isPending || isSubmitting || handedOff;

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Camp sessions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            {CAMP_SESSIONS.map((s) => (
              <label
                key={s.id}
                className="flex items-center gap-3 rounded-md border p-3 text-sm"
              >
                <input
                  type="checkbox"
                  value={s.id}
                  className="size-4"
                  {...form.register("sessions")}
                />
                {s.label}
              </label>
            ))}
          </div>
          {sessionsError ? (
            <p className="text-xs text-destructive">{sessionsError}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Student</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field form={form} name="student_name" label="Student's name" />
          <Field
            form={form}
            name="student_dob"
            label="Date of birth"
            type="date"
            min="1900-01-01"
            max={todayISO()}
          />
          <Field form={form} name="school_name" label="School name" />
          <div className="space-y-1.5">
            <Label htmlFor="tshirt">T-shirt size</Label>
            <select
              id="tshirt"
              aria-invalid={!!form.formState.errors.tshirt}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
              {...form.register("tshirt")}
            >
              <option value="">Select a size…</option>
              {CAMP_TSHIRT_SIZES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            {form.formState.errors.tshirt ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.tshirt.message as string}
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-2">
            <TextField form={form} name="address" label="Address" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Parent / guardian</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field form={form} name="parent_name" label="Parent's name" />
          <Field form={form} name="email" label="Email" type="email" />
          <Field form={form} name="phone" label="Phone" phone />
          <Field
            form={form}
            name="best_way_to_contact"
            label="Best way to contact"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Emergency contacts</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field
            form={form}
            name="emergency_contact_name1"
            label="Contact 1 name"
          />
          <Field
            form={form}
            name="emergency_relationship1"
            label="Relationship"
          />
          <Field form={form} name="emergency_phone1" label="Phone" phone />
          <Field
            form={form}
            name="emergency_contact_name2"
            label="Contact 2 name"
          />
          <Field
            form={form}
            name="emergency_relationship2"
            label="Relationship"
          />
          <Field form={form} name="emergency_phone2" label="Phone" phone />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Health &amp; behavioral</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <TextField
            form={form}
            name="medical_conditions"
            label="Medical conditions"
          />
          <TextField
            form={form}
            name="regular_medications"
            label="Regular medications"
          />
          <TextField form={form} name="special_diet" label="Special diet" />
          <TextField
            form={form}
            name="behavioral_or_emotional"
            label="Behavioral or emotional needs"
          />
          <TextField
            form={form}
            name="sensory_aversions"
            label="Sensory aversions"
          />
          <TextField
            form={form}
            name="child_reinforcers"
            label="Child reinforcers"
          />
          <TextField form={form} name="safety_info" label="Safety info" />
          <TextField
            form={form}
            name="sunscreen"
            label="Sunscreen instructions"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Goals &amp; about</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field form={form} name="goal_1" label="Goal 1" />
            <Field form={form} name="goal_2" label="Goal 2" />
            <Field form={form} name="goal_3" label="Goal 3" />
            <Field form={form} name="goal_4" label="Goal 4" />
          </div>
          <TextField
            form={form}
            name="goals_description"
            label="Goals description"
          />
          <TextField
            form={form}
            name="about_super_student"
            label="About your super student"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Consent</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field
            form={form}
            name="important_name"
            label="Important person's name"
          />
          <Field
            form={form}
            name="important_date"
            label="Important date"
            type="date"
          />
          <div className="space-y-1.5">
            <Label htmlFor="photograph_release">Photograph release</Label>
            <select
              id="photograph_release"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
              {...form.register("photograph_release")}
            >
              <option value="0">No, do not photograph my child</option>
              <option value="1">Yes, I give permission</option>
            </select>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between border-t pt-4">
        <div className="text-sm text-muted-foreground">
          Registration fee:{" "}
          <span className="font-semibold text-foreground">
            {formatCurrency(CAMP_FEE)}
          </span>
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Continue to payment
        </Button>
      </div>
    </form>
  );
}
