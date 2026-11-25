"use client";

/**
 * The three panels the student record writes with: a medication, a physician
 * and a parent.
 *
 * They are the app's sheets, field for field — same labels, same order, same
 * required marks, same wording — because the record is one record whichever
 * device is looking at it. Each one hands its row back to the tab that opened
 * it; the tab sends the whole list, because that is what the endpoint takes.
 *
 * Each is mounted only while it is open, as on the phone, so it always starts
 * from the row that was clicked rather than from whatever was edited before.
 */
import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { phoneSchema } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { handleCloseRequest } from "@/shared/ui/dismiss-guard";
import { FieldNote } from "@/shared/ui/field-note";
import { FormSelect } from "@/shared/ui/form-select";
import { PhoneInput } from "@/shared/ui/phone-input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import { existingAccountNote } from "@/features/auth/lib/account-match";
import { useExistingAccount } from "@/features/auth/use-existing-account";

import {
  ADMINISTER_OPTIONS,
  MEDICATION_ROUTE_OPTIONS,
  MEDICATION_TYPE_OPTIONS,
  PHYSICIAN_TYPE_OPTIONS,
  RELATIONSHIP_OPTIONS,
} from "../options";
import type {
  GuardianInput,
  MedicationInput,
  PhysicianInput,
} from "../schemas";

/* ------------------------------- shared parts ------------------------------- */

function Field({
  label,
  htmlFor,
  required,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/** A US number, written the way it is typed. */
const digitsOf = (value: string) => value.replace(/\D/g, "").slice(0, 10);

/**
 * Whether there is typed work in the sheet.
 *
 * A sheet holds one row and nothing else, so the row as it stands against the
 * row it opened with is the whole answer — and it is what Escape and the
 * backdrop would throw away.
 */
const isChanged = (draft: unknown, initial: unknown) =>
  JSON.stringify(draft) !== JSON.stringify(initial);

/* -------------------------------- medication -------------------------------- */

export const EMPTY_MEDICATION: MedicationInput = {
  name: "",
  dosage: "",
  type: "",
  route: "",
  administer: "",
  time: "",
};

export function MedicationSheet({
  initial,
  isEdit,
  isSaving,
  onCancel,
  onSave,
}: {
  initial: MedicationInput;
  isEdit: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (medication: MedicationInput) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");

  const set = <K extends keyof MedicationInput>(
    key: K,
    value: MedicationInput[K],
  ) => setDraft((prev) => ({ ...prev, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.name?.trim()) {
      setError("Medication name is required");
      return;
    }
    onSave({ ...draft, name: draft.name.trim() });
  };

  return (
    <Dialog
      open
      /* Cancel discards the row; Escape and the backdrop no longer do it by
         accident. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: onCancel,
          hasUnsavedWork: isChanged(draft, initial),
          isBusy: isSaving,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit medication" : "Add medication"}
          </DialogTitle>
        </DialogHeader>

        <form id="medication-sheet" onSubmit={submit}>
          <div className="space-y-4">
            <Field
              label="Medication name"
              htmlFor="med-name"
              required
              error={error}
            >
              <Input
                id="med-name"
                value={draft.name ?? ""}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Paracetamol"
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Dosage" htmlFor="med-dosage">
                <Input
                  id="med-dosage"
                  value={draft.dosage ?? ""}
                  onChange={(e) => set("dosage", e.target.value)}
                  placeholder="60 mg"
                />
              </Field>
              <Field label="Type" htmlFor="med-type">
                <FormSelect
                  id="med-type"
                  value={draft.type ?? ""}
                  onChange={(v) => set("type", v)}
                  options={MEDICATION_TYPE_OPTIONS}
                  placeholder="Select type…"
                />
              </Field>
              <Field label="Route" htmlFor="med-route">
                <FormSelect
                  id="med-route"
                  value={draft.route ?? ""}
                  onChange={(v) => set("route", v)}
                  options={MEDICATION_ROUTE_OPTIONS}
                  placeholder="Select route…"
                />
              </Field>
              <Field label="Administer" htmlFor="med-administer">
                <FormSelect
                  id="med-administer"
                  value={draft.administer ?? ""}
                  onChange={(v) => set("administer", v)}
                  options={ADMINISTER_OPTIONS}
                  placeholder="Select…"
                />
              </Field>
              <Field label="Time" htmlFor="med-time">
                <Input
                  id="med-time"
                  type="time"
                  value={toHhMm(draft.time)}
                  onChange={(e) => set("time", e.target.value)}
                />
              </Field>
            </div>
          </div>
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button type="submit" form="medication-sheet" disabled={isSaving}>
            {isSaving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {isEdit ? "Save changes" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Records hold "2:58 AM" as well as "14:30"; the input wants the latter. */
function toHhMm(value: string | null | undefined): string {
  const raw = value?.trim();
  if (!raw) return "";
  if (/^\d{1,2}:\d{2}$/.test(raw)) return raw.padStart(5, "0");
  const match = /^(\d{1,2}):(\d{2})\s*([AaPp])/.exec(raw);
  if (!match) return "";
  let hour = Number(match[1]) % 12;
  if (match[3]?.toLowerCase() === "p") hour += 12;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

/* -------------------------------- physician --------------------------------- */

export const EMPTY_PHYSICIAN: PhysicianInput = {
  name: "",
  phone: "",
  email: "",
  type: "",
};

export function PhysicianSheet({
  initial,
  isEdit,
  isSaving,
  onCancel,
  onSave,
}: {
  initial: PhysicianInput;
  isEdit: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (physician: PhysicianInput) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof PhysicianInput>(
    key: K,
    value: PhysicianInput[K],
  ) => setDraft((prev) => ({ ...prev, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!draft.name?.trim()) next.name = "Physician name is required";
    const phone = digitsOf(draft.phone ?? "");
    if (phone && phone.length !== 10)
      next.phone = "Enter a valid 10-digit phone number";
    const email = draft.email?.trim() ?? "";
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      next.email = "Enter a valid email address";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    onSave({
      ...draft,
      name: draft.name?.trim(),
      phone,
      email,
    });
  };

  return (
    <Dialog
      open
      /* Cancel discards the row; Escape and the backdrop no longer do it by
         accident. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: onCancel,
          hasUnsavedWork: isChanged(draft, initial),
          isBusy: isSaving,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit physician" : "Add physician"}
          </DialogTitle>
        </DialogHeader>

        <form id="physician-sheet" onSubmit={submit}>
          <div className="space-y-4">
            <Field
              label="Physician name"
              htmlFor="phy-name"
              required
              error={errors.name}
            >
              <Input
                id="phy-name"
                value={draft.name ?? ""}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Dr. Emma Wilson"
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Contact number"
                htmlFor="phy-phone"
                error={errors.phone}
              >
                <PhoneInput
                  id="phy-phone"
                  value={draft.phone ?? ""}
                  onChange={(value) => set("phone", digitsOf(value))}
                />
              </Field>
              <Field
                label="Email address"
                htmlFor="phy-email"
                error={errors.email}
              >
                <Input
                  id="phy-email"
                  value={draft.email ?? ""}
                  onChange={(e) => set("email", e.target.value)}
                  placeholder="clinic@example.com"
                  inputMode="email"
                />
              </Field>
            </div>

            <Field label="Physician type" htmlFor="phy-type">
              <FormSelect
                id="phy-type"
                value={draft.type ?? ""}
                onChange={(v) => set("type", v)}
                options={PHYSICIAN_TYPE_OPTIONS}
                placeholder="Select type…"
              />
            </Field>
          </div>
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button type="submit" form="physician-sheet" disabled={isSaving}>
            {isSaving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {isEdit ? "Save changes" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------- parent ---------------------------------- */

export const EMPTY_PARENT: GuardianInput = {
  name: "",
  relationship: "",
  phone_number: "",
  email: "",
  address: "",
  is_primary: false,
  parent_priority: 0,
};

export function ParentSheet({
  initial,
  isEdit,
  isSaving,
  onCancel,
  onSave,
}: {
  initial: GuardianInput;
  isEdit: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (parent: GuardianInput) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});

  /**
   * Whether the school already employs the person being typed in.
   *
   * Said here, under the number, because here is where it is still useful: the
   * office can see it is the same Rohit before a second record of him exists.
   * It never stops the save — a teacher's child is enrolled the same way as
   * anybody else's, and the parent account the enrolment reuses is worked out
   * on the server (`ensureParentAccount`).
   */
  const alreadyHere = useExistingAccount(
    "parent",
    draft.phone_number,
    draft.email,
  );

  const set = <K extends keyof GuardianInput>(
    key: K,
    value: GuardianInput[K],
  ) => setDraft((prev) => ({ ...prev, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!draft.name?.trim()) next.name = "Parent name is required";
    if (!draft.relationship?.trim())
      next.relationship = "Relationship is required";
    /*
     * The same rule the wizard applies, not merely ten digits.
     *
     * The sheet accepted 1234567890, drew a saved card for it, and the wizard
     * then refused the whole record on a number the office had already been
     * told was fine — with the complaint landing on a row, not a field. One
     * rule, in one place: `phoneSchema`.
     */
    const phone = digitsOf(draft.phone_number ?? "");
    const checkedPhone = phoneSchema.safeParse(draft.phone_number ?? "");
    if (!checkedPhone.success)
      next.phone_number =
        checkedPhone.error.issues[0]?.message ??
        "Enter a valid 10-digit US phone number";
    const email = draft.email?.trim() ?? "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      next.email = "Enter a valid email address";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    onSave({
      ...draft,
      name: draft.name.trim(),
      phone_number: checkedPhone.success ? checkedPhone.data : phone,
      email,
    });
  };

  return (
    <Dialog
      open
      /* Cancel discards the row; Escape and the backdrop no longer do it by
         accident. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: onCancel,
          hasUnsavedWork: isChanged(draft, initial),
          isBusy: isSaving,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit parent" : "Add parent"}</DialogTitle>
        </DialogHeader>

        <form id="parent-sheet" onSubmit={submit}>
          <div className="space-y-4">
            <Field
              label="Parent name"
              htmlFor="par-name"
              required
              error={errors.name}
            >
              <Input
                id="par-name"
                value={draft.name ?? ""}
                onChange={(e) => set("name", e.target.value)}
              />
            </Field>

            <Field
              label="Relationship to child"
              htmlFor="par-rel"
              required
              error={errors.relationship}
            >
              <FormSelect
                id="par-rel"
                value={draft.relationship ?? ""}
                onChange={(v) => set("relationship", v)}
                options={RELATIONSHIP_OPTIONS}
                placeholder="Select relationship…"
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Contact number"
                htmlFor="par-phone"
                required
                error={errors.phone_number}
              >
                <PhoneInput
                  id="par-phone"
                  value={draft.phone_number ?? ""}
                  onChange={(value) => set("phone_number", digitsOf(value))}
                />
              </Field>
              <Field
                label="Email"
                htmlFor="par-email"
                required
                error={errors.email}
              >
                <Input
                  id="par-email"
                  value={draft.email ?? ""}
                  onChange={(e) => set("email", e.target.value)}
                  placeholder="name@example.com"
                  inputMode="email"
                />
              </Field>
            </div>

            <FieldNote>{existingAccountNote(alreadyHere)}</FieldNote>

            {/* Optional, as on the phone app: a family with no address on file
                can still be added. The server and the table take it blank. */}
            <Field label="Address" htmlFor="par-address" error={errors.address}>
              <Textarea
                id="par-address"
                rows={3}
                value={draft.address ?? ""}
                onChange={(e) => set("address", e.target.value)}
              />
            </Field>

            {/* The two flags the app asks for, with the same explanations. */}
            <CheckRow
              label="Primary parent"
              hint="Their name and number become the student's guardian details."
              checked={Boolean(draft.is_primary)}
              onChange={(v) => set("is_primary", v)}
            />
            <CheckRow
              label="Emergency contact"
              hint="Who the school calls first if something happens."
              checked={(draft.parent_priority ?? 0) > 0}
              onChange={(v) => set("parent_priority", v ? 1 : 0)}
            />
          </div>
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button type="submit" form="parent-sheet" disabled={isSaving}>
            {isSaving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {isEdit ? "Save changes" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CheckRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-chip border border-border px-4 py-3">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
