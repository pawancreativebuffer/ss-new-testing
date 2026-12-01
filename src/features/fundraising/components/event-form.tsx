"use client";

/**
 * Event create/edit form (legacy `EventController@store`/`updateEvent`). Text fields via
 * react-hook-form; the four single images (background / banner / banner2 / donation) plus the
 * "sponsored by" gallery upload as FormData file parts. On edit, stored images show with a
 * remove control (legacy `deleteImage`).
 */
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, Loader2, X } from "lucide-react";
import { useForm, type FieldPath, type UseFormReturn } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { htmlToPlainText } from "@/lib/format";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { FieldError } from "@/shared/ui/field-error";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";

import {
  clearEventImageAction,
  deleteSponsoredImageAction,
  saveEventAction,
} from "../actions";
import { eventFormSchema } from "../schemas";
import type { EventDetail, EventImageField } from "../types";

interface FormValues {
  name: string;
  date: string;
  start_time: string;
  end_time: string;
  address: string;
  city: string;
  state: string;
  country: string;
  zip_code: string;
  goal_total_amount: string;
  main_heading: string;
  sub_heading: string;
  donation_text: string;
}

function defaults(initial: EventDetail | null): FormValues {
  const s = (v: string | number | null | undefined) =>
    v === null || v === undefined ? "" : String(v);
  return {
    name: s(initial?.name),
    date: initial?.date ? initial.date.slice(0, 10) : "",
    start_time: s(initial?.start_time),
    end_time: s(initial?.end_time),
    address: s(initial?.address),
    city: s(initial?.city),
    state: s(initial?.state),
    country: s(initial?.country),
    zip_code: s(initial?.zip_code),
    goal_total_amount: s(initial?.goal_total_amount),
    main_heading: s(initial?.main_heading),
    sub_heading: s(initial?.sub_heading),
    /* Copy written in the legacy portal's WYSIWYG is on file as HTML, and this
       box would hand it back tag and all. The editor is shown the words; what
       they save is the plain text they were looking at. */
    donation_text: htmlToPlainText(initial?.donation_text),
  };
}

function Field({
  form,
  name,
  label,
  type = "text",
  maxLength,
  numeric,
}: {
  form: UseFormReturn<FormValues>;
  name: keyof FormValues;
  label: string;
  type?: string;
  /** Cap the number of characters (a zip is nine digits at most). */
  maxLength?: number;
  /** Ask the phone for its number pad. */
  numeric?: boolean;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        type={type}
        maxLength={maxLength}
        inputMode={numeric ? "numeric" : undefined}
        aria-invalid={!!error}
        {...form.register(name)}
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

const SINGLE_IMAGES: { field: EventImageField; label: string }[] = [
  { field: "background_image", label: "Background image" },
  { field: "banner_image", label: "Banner image" },
  { field: "banner_image2", label: "Banner image 2" },
  { field: "donation_image", label: "Donation image" },
];

/**
 * One picture on the event's public page.
 *
 * A bare file input said "No file chosen" beside a broken thumbnail stretched
 * to whatever the alt text needed. This is the shape every other upload in the
 * portal takes: the picture as it will be seen, a cross to take it off, and one
 * button that says what it does. A URL the server can no longer resolve shows
 * as an empty frame rather than as a torn-image icon and a line of alt text.
 */
function ImageField({
  id,
  label,
  url,
  multiple = false,
  onRemove,
  children,
}: {
  id: string;
  label: string;
  url?: string | null;
  multiple?: boolean;
  onRemove?: () => void;
  /** The thumbnails, when a field holds several. */
  children?: ReactNode;
}) {
  const [file, setFile] = useState<string>("");
  const ref = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>

      {children ??
        (url ? <Thumb url={url} alt={label} onRemove={onRemove} /> : null)}

      <input
        ref={ref}
        id={id}
        name={id}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          setFile(
            picked.length === 0
              ? ""
              : picked.length === 1
                ? (picked[0]?.name ?? "")
                : `${picked.length} files`,
          );
        }}
      />
      <Button
        type="button"
        variant="outline"
        className="w-full gap-2"
        onClick={() => ref.current?.click()}
      >
        <ImageIcon className="size-4" />
        {file || (multiple ? "Choose images" : "Choose an image")}
      </Button>
    </div>
  );
}

/** One thumbnail, with the cross that takes it off. */
function Thumb({
  url,
  alt,
  onRemove,
}: {
  url: string;
  alt: string;
  onRemove?: () => void;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative inline-block">
      <div className="flex h-20 w-28 items-center justify-center overflow-hidden rounded-control border border-border bg-muted">
        {failed ? (
          <span className="text-[12px] text-muted-foreground">Unavailable</span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt={alt}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
            onError={() => setFailed(true)}
          />
        )}
      </div>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          title="Remove"
          aria-label={`Remove ${alt}`}
          className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-danger-soft text-danger-foreground shadow-sm transition-colors hover:bg-destructive hover:text-white"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

export function EventForm({
  mode,
  eventId,
  initial = null,
}: {
  mode: "create" | "edit";
  eventId?: number;
  initial?: EventDetail | null;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({ defaultValues: defaults(initial) });

  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  // Locally hide stored images the user removed, without a full reload.
  const [clearedSingles, setClearedSingles] = useState<Set<EventImageField>>(
    new Set(),
  );
  const [removedSponsored, setRemovedSponsored] = useState<Set<number>>(
    new Set(),
  );

  const currentUrl = (field: EventImageField): string | null => {
    if (!initial || clearedSingles.has(field)) return null;
    const map: Record<EventImageField, string | null> = {
      background_image: initial.background_image_url,
      banner_image: initial.banner_image_url,
      banner_image2: initial.banner_image2_url,
      donation_image: initial.donation_image_url,
    };
    return map[field];
  };

  /*
   * Removing a picture asks first, like every other delete in the portal.
   *
   * One question, two kinds of answer: a named slot on the event, or one of the
   * sponsors' images.
   */
  /* Deleting a sponsor's image is Admin on Fundraising for a written role. */
  const canDeleteSponsored = useCan("fundraising", "admin") ?? true;
  const [toRemove, setToRemove] = useState<
    | { kind: "single"; field: EventImageField }
    | { kind: "sponsored"; id: number }
    | null
  >(null);

  const onClearSingle = (field: EventImageField) => {
    if (!eventId) return;
    startTransition(async () => {
      const res = await clearEventImageAction(eventId, field);
      if (res.ok) {
        setClearedSingles((prev) => new Set(prev).add(field));
        toast.success("Image removed.");
      } else {
        toast.error(res.error);
      }
    });
  };

  const onRemoveSponsored = (imageId: number) => {
    startTransition(async () => {
      const res = await deleteSponsoredImageAction(imageId);
      if (res.ok) {
        setRemovedSponsored((prev) => new Set(prev).add(imageId));
        toast.success("Image removed.");
      } else {
        toast.error(res.error);
      }
    });
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const formEl = e.currentTarget;
    void form.handleSubmit((values) => {
      const payload = {
        name: values.name,
        date: values.date || null,
        start_time: values.start_time || null,
        end_time: values.end_time || null,
        address: values.address || null,
        city: values.city || null,
        state: values.state || null,
        country: values.country || null,
        zip_code: values.zip_code === "" ? null : values.zip_code,
        goal_total_amount:
          values.goal_total_amount === "" ? null : values.goal_total_amount,
        main_heading: values.main_heading || null,
        sub_heading: values.sub_heading || null,
        donation_text: values.donation_text || null,
      };

      const parsed = eventFormSchema.safeParse(payload);
      if (!parsed.success) {
        for (const i of parsed.error.issues)
          form.setError(i.path.join(".") as FieldPath<FormValues>, {
            message: i.message,
          });
        /* Said out loud as well as on the field: a complaint about the
           donation text was set on a box that drew nothing, so Save did
           nothing at all and gave no reason. */
        toast.error(
          parsed.error.issues[0]?.message ?? "Check the form and try again.",
        );
        return;
      }

      const fd = new FormData();
      fd.set("payload", JSON.stringify(payload));

      startTransition(async () => {
        /*
         * Every picture goes straight to S3 and the form carries its key.
         *
         * An event page can hold six images at once, which used to be six files
         * pushed through the app server in a single request.
         */
        /* A refused picture used to throw out of here and be caught by
           nobody, leaving the form spinning over six uploads with no word of
           which one had failed — so the one that did is named. */
        try {
          for (const { field } of SINGLE_IMAGES) {
            const input = formEl.elements.namedItem(field);
            const file =
              input instanceof HTMLInputElement ? input.files?.[0] : undefined;
            if (file) {
              try {
                fd.set(
                  `${field}_key`,
                  await uploadToS3(file, { category: "events" }),
                );
              } catch (uploadError) {
                throw new Error(`${file.name}: ${uploadFailure(uploadError)}`);
              }
            }
          }
          const sponsoredInput = formEl.elements.namedItem("sponsored_by");
          if (sponsoredInput instanceof HTMLInputElement) {
            for (const file of Array.from(sponsoredInput.files ?? [])) {
              try {
                fd.append(
                  "sponsored_by_key",
                  await uploadToS3(file, { category: "events" }),
                );
              } catch (uploadError) {
                throw new Error(`${file.name}: ${uploadFailure(uploadError)}`);
              }
            }
          }
        } catch (uploadError) {
          toast.error(uploadFailure(uploadError));
          return;
        }

        const res = await saveEventAction(eventId ?? null, fd);
        if (res.ok) {
          toast.success(
            mode === "create" ? "Event created." : "Event updated.",
          );
          closeAfterSave(ROUTES.schoolAdmin.fundraisingLiveEvents);
        } else {
          toast.error(res.error);
          if (res.fieldErrors)
            for (const [path, message] of Object.entries(res.fieldErrors))
              form.setError(path as FieldPath<FormValues>, { message });
        }
      });
    })(e);
  };

  const sponsored = (initial?.sponsored_images ?? []).filter(
    (img) => !removedSponsored.has(img.id),
  );

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      <div className="space-y-5">
        <Field form={form} name="name" label="Event name" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field form={form} name="date" label="Date" type="date" />
          <Field form={form} name="start_time" label="Start time" type="time" />
          <Field form={form} name="end_time" label="End time" type="time" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field form={form} name="address" label="Address" />
          <Field form={form} name="city" label="City" />
          <Field form={form} name="state" label="State" />
          <Field form={form} name="country" label="Country" />
          <Field
            form={form}
            name="zip_code"
            label="Zip code"
            maxLength={9}
            numeric
          />
          <Field
            form={form}
            name="goal_total_amount"
            label="Goal amount ($)"
            type="number"
          />
        </div>
        <Field form={form} name="main_heading" label="Main heading" />
        <Field form={form} name="sub_heading" label="Sub heading" />
        <div className="space-y-1.5">
          <Label htmlFor="donation_text">Donation text</Label>
          <Textarea
            id="donation_text"
            rows={4}
            /* The length the schema takes, so the box stops at the limit
               instead of refusing the form after it is written. */
            maxLength={2000}
            aria-invalid={!!form.formState.errors.donation_text}
            {...form.register("donation_text")}
          />
          <FieldError>
            {form.formState.errors.donation_text?.message as string | undefined}
          </FieldError>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {SINGLE_IMAGES.map(({ field, label }) => (
            <ImageField
              key={field}
              id={field}
              label={label}
              url={currentUrl(field)}
              onRemove={() => setToRemove({ kind: "single", field })}
            />
          ))}
        </div>

        <ImageField id="sponsored_by" label="Sponsored-by logos" multiple>
          {sponsored.length > 0 ? (
            <div className="flex flex-wrap gap-3">
              {sponsored.map((img) =>
                img.url ? (
                  <Thumb
                    key={img.id}
                    url={img.url}
                    alt="Sponsor logo"
                    onRemove={
                      canDeleteSponsored
                        ? () => setToRemove({ kind: "sponsored", id: img.id })
                        : undefined
                    }
                  />
                ) : null,
              )}
            </div>
          ) : null}
        </ImageField>
      </div>

      {/* At the bottom of the panel while the form is short; once it is long
          enough to scroll they travel with it. */}
      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.back()}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {mode === "create" ? "Create event" : "Save changes"}
        </Button>
      </div>

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => {
          if (!open) setToRemove(null);
        }}
        title="Remove this image?"
        description="It comes off the public event page as soon as the event is saved."
        confirmLabel="Remove"
        destructive
        loading={isPending}
        onConfirm={() => {
          if (!toRemove) return;
          if (toRemove.kind === "single") onClearSingle(toRemove.field);
          else onRemoveSponsored(toRemove.id);
          setToRemove(null);
        }}
      />
    </form>
  );
}
