import { z } from "zod";

import { CAMP_SESSIONS, CAMP_TSHIRT_SIZES } from "@/config/constants";

const SESSION_IDS = CAMP_SESSIONS.map((s) => s.id);
const TSHIRT_IDS = CAMP_TSHIRT_SIZES.map((s) => s.id);

const optionalText = z
  .string()
  .trim()
  .max(5000)
  .optional()
  .transform((v) => (v ? v : undefined));

const optionalString = z
  .string()
  .trim()
  .max(255)
  .optional()
  .transform((v) => (v ? v : undefined));

/**
 * Summer-camp registration (legacy `Api\CampController@summerRegistration`). Mirrors the
 * `camp_registrations` columns. Essentials are required; the long medical/behavioral fields are
 * optional. `sessions` are the selected session ids; `photograph_release` is a 0/1 flag.
 */
export const campRegistrationSchema = z.object({
  // Student
  student_name: z.string().trim().min(1, "Enter the student's name.").max(255),
  student_dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the student's date of birth.")
    .refine((v) => {
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);
      return new Date(`${v}T00:00:00`).getTime() <= endOfToday.getTime();
    }, "Date of birth cannot be in the future."),
  school_name: optionalString,
  tshirt: z.coerce
    .number()
    .refine((v) => TSHIRT_IDS.includes(v), "Choose a t-shirt size."),
  address: optionalText,

  // Parent / guardian
  parent_name: z.string().trim().min(1, "Enter the parent's name.").max(255),
  email: z.string().trim().email("Enter a valid email address.").max(255),
  phone: z.string().trim().min(1, "Enter a phone number.").max(255),
  best_way_to_contact: optionalString,

  // Emergency contacts
  emergency_contact_name1: optionalString,
  emergency_relationship1: optionalString,
  emergency_phone1: optionalString,
  emergency_contact_name2: optionalString,
  emergency_relationship2: optionalString,
  emergency_phone2: optionalString,

  // Health & behavioral
  safety_info: optionalText,
  medical_conditions: optionalText,
  regular_medications: optionalText,
  behavioral_or_emotional: optionalText,
  sensory_aversions: optionalText,
  child_reinforcers: optionalText,
  special_diet: optionalText,
  goals_description: optionalText,
  about_super_student: optionalText,
  sunscreen: optionalText,

  // Goals
  goal_1: optionalString,
  goal_2: optionalString,
  goal_3: optionalString,
  goal_4: optionalString,

  // Important person
  important_name: optionalString,
  important_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),

  // Consents
  photograph_release: z.coerce.number().int().min(0).max(1).default(0),

  // Sessions (at least one)
  sessions: z
    .array(z.coerce.number())
    .min(1, "Choose at least one session.")
    .refine(
      (arr) => arr.every((s) => SESSION_IDS.includes(s)),
      "Choose a session from the list.",
    ),
});

export type CampRegistrationInput = z.infer<typeof campRegistrationSchema>;
