"use client";

/**
 * Profile editor (legacy `settings/profile` Basic Details + Address tabs). String-typed
 * react-hook-form; validates with `profileFormSchema`, builds `FormData` (so the avatar
 * uploads), and calls `updateProfileAction`. Teacher-only fields render only for teachers.
 * Email/phone changes by teachers are routed to admin approval server-side — the form notes
 * this inline.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import {
  Controller,
  useForm,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { getInitials } from "@/lib/format";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { todayISO } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/shared/ui";

import { updateProfileAction } from "../actions";
import { profileFormSchema } from "../schemas";
import type { ProfileDetail } from "../types";

interface FormValues {
  name: string;
  email: string;
  phone: string;
  gender: string;
  dob: string;
  joining_date: string;
  experience: string;
  qualification: string;
  address: string;
  city: string;
  state: string;
  country: string;
  zipcode: string;
}
type FieldName = keyof FormValues;

function buildDefaults(p: ProfileDetail): FormValues {
  const s = (v: string | null | undefined) => v ?? "";
  return {
    name: s(p.name),
    email: s(p.email),
    phone: s(p.phone),
    gender: s(p.gender),
    dob: s(p.dob),
    joining_date: s(p.joining_date),
    experience: s(p.experience),
    qualification: s(p.qualification),
    address: s(p.address),
    city: s(p.city),
    state: s(p.state),
    country: s(p.country),
    zipcode: s(p.zipcode),
  };
}

function TextField({
  form,
  name,
  label,
  type = "text",
  disabled,
  phone,
  min,
  max,
  maxLength,
  numeric,
}: {
  form: UseFormReturn<FormValues>;
  name: FieldName;
  label: string;
  /** Ask for it the way every phone field does. */
  phone?: boolean;
  type?: string;
  disabled?: boolean;
  /** Range for a date field — a birth date stops at today. */
  min?: string;
  max?: string;
  /** Cap the number of characters (a zip is nine digits at most). */
  maxLength?: number;
  /** Ask the phone for its number pad. */
  numeric?: boolean;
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
          maxLength={maxLength}
          inputMode={numeric ? "numeric" : undefined}
          disabled={disabled}
          aria-invalid={!!error}
          {...form.register(name)}
        />
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-bold">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function ProfileForm({ profile }: { profile: ProfileDetail }) {
  const router = useRouter();
  /* Staff under a written role keep a staff record too. */
  const isTeacher =
    profile.role === ROLE.TEACHER || profile.role === ROLE.CUSTOM;
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const form = useForm<FormValues>({ defaultValues: buildDefaults(profile) });

  const onImageChange = (file: File | null) => {
    setImageFile(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  };
  const imagePreview = previewUrl ?? profile.image_url ?? null;

  const applyErrors = (errors: { path: string; message: string }[]) => {
    for (const { path, message } of errors)
      form.setError(path as FieldPath<FormValues>, { message });
  };

  const onSubmit = form.handleSubmit((values) => {
    const parsed = profileFormSchema.safeParse(values);
    if (!parsed.success) {
      applyErrors(
        parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      );
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.append("payload", JSON.stringify(values));
      if (imageFile) {
        /* Straight to S3; the form only carries the key it was given. A
           refused picture used to be caught by nobody, leaving the button
           spinning with nothing said. */
        try {
          fd.append(
            "image_key",
            await uploadToS3(imageFile, { category: "profiles" }),
          );
        } catch (uploadError) {
          toast.error(uploadFailure(uploadError));
          return;
        }
      }
      const res = await updateProfileAction(fd);
      if (res.ok) {
        toast.success(res.message ?? "Profile updated successfully.");
        router.refresh();
      } else {
        toast.error(res.error);
        if (res.fieldErrors)
          applyErrors(
            Object.entries(res.fieldErrors).map(([path, message]) => ({
              path,
              message,
            })),
          );
      }
    });
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* The face, centred, with the camera badge on its corner — the same
          block the phone opens this screen with. */}
      <div className="flex flex-col items-center gap-2 pt-1 pb-2 text-center">
        <button
          type="button"
          onClick={() => document.getElementById("image")?.click()}
          aria-label="Change your photo"
          className="relative block size-24 rounded-full"
        >
          <span className="block size-full overflow-hidden rounded-full border bg-muted">
            {imagePreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imagePreview}
                alt={profile.name ?? ""}
                className="size-full object-cover"
              />
            ) : (
              <span className="flex size-full items-center justify-center text-xl font-semibold text-muted-foreground">
                {getInitials(profile.name)}
              </span>
            )}
          </span>
          <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border-[3px] border-background bg-success text-white">
            <Camera className="size-3.5" />
          </span>
        </button>
        <span className="text-xs text-muted-foreground">
          Tap to change photo
        </span>
        <input
          id="image"
          type="file"
          accept="image/png,image/jpeg,image/jpg"
          className="hidden"
          onChange={(e) => {
            onImageChange(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <div>
          <p className="text-base font-semibold">{profile.name ?? "You"}</p>
          <span className="mt-1.5 inline-block rounded-chip bg-muted px-3 py-1 text-[12px] font-bold text-muted-foreground">
            {profile.role_label}
          </span>
        </div>
      </div>

      <Section title="Basic Details">
        <TextField form={form} name="name" label="Full name" />
        <TextField form={form} name="email" label="Email" type="email" />
        <TextField form={form} name="phone" label="Phone" phone />
        {profile.staff_id ? (
          <div className="space-y-1.5">
            <Label>Staff ID</Label>
            <Input value={profile.staff_id} disabled readOnly />
          </div>
        ) : null}
        {isTeacher ? (
          <>
            <TextField form={form} name="gender" label="Gender" />
            <TextField
              form={form}
              name="dob"
              label="Date of birth"
              type="date"
              min="1900-01-01"
              max={todayISO()}
            />
            <TextField
              form={form}
              name="joining_date"
              label="Joining date"
              type="date"
            />
            <TextField form={form} name="qualification" label="Qualification" />
            <TextField form={form} name="experience" label="Experience" />
          </>
        ) : null}
      </Section>

      {isTeacher ? (
        <Section title="Address Detail">
          <TextField form={form} name="address" label="Address" />
          <TextField form={form} name="city" label="City" />
          <TextField form={form} name="state" label="State" />
          <TextField form={form} name="country" label="Country" />
          <TextField
            form={form}
            name="zipcode"
            label="Zip code"
            maxLength={10}
            numeric
          />
        </Section>
      ) : null}

      {isTeacher ? (
        <p className="text-xs text-muted-foreground">
          Changing your email or phone sends an approval request to an
          administrator; your other details save immediately.
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t pt-4">
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Save changes
        </Button>
      </div>
    </form>
  );
}
