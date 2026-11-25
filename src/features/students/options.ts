import type { SelectOption } from "@/types";

/**
 * Every choice a student's record offers, in one place — copied value for value
 * from the app (`students.schema.ts`).
 *
 * These strings are stored as they are typed, so a list that differs by a space
 * writes a different value for the same thing: the web wrote
 * "Intravenous (IV)" where the phone wrote "Intravenous(IV)", and a record then
 * read one way on one device and another way on the other. The app is the
 * spelling; the web follows it.
 */
const asOptions = (values: readonly string[]): SelectOption[] =>
  values.map((value) => ({ value, label: value }));

export const GENDER_OPTIONS = asOptions(["Male", "Female", "Other"]);

export const YES_NO_OPTIONS = asOptions(["No", "Yes"]);

export const EDUCATION_MODE_OPTIONS = asOptions(["Full Time", "Part Time"]);

export const RELATIONSHIP_OPTIONS = asOptions([
  "Father",
  "Mother",
  "Brother",
  "Sister",
  "Caregiver",
  "Uncle",
  "Grandparent",
  "Other",
]);

export const MEDICATION_TYPE_OPTIONS = asOptions([
  "Tablet",
  "Syrup",
  "Injection",
  "Capsule",
  "Ointment",
  "Drops",
  "Inhaler",
  "Suppository",
  "Patch",
  "Powder",
  "Spray",
  "Lotion",
  "Gel",
  "Other",
]);

export const MEDICATION_ROUTE_OPTIONS = asOptions([
  "Oral",
  "Intravenous(IV)",
  "Intramuscular(IM)",
  "Subcutaneous(Subcut)",
  "Injection",
  "Topical",
  "Inhalation",
  "Buccal",
  "Nasal",
  "Transdermal",
  "Ophthalmic(eye)",
  "Otic(ear)",
  "Other",
]);

export const ADMINISTER_OPTIONS = asOptions([
  "Before Breakfast",
  "After Breakfast",
  "Before Lunch",
  "After Lunch",
  "Before Dinner",
  "After Dinner",
  "At Bedtime",
  "Morning",
  "Afternoon",
  "Evening",
  "Night",
  "As Needed (PRN)",
]);

export const PHYSICIAN_TYPE_OPTIONS = asOptions([
  "General Physician",
  "Pediatrician",
  "Dentist",
  "Other",
]);
