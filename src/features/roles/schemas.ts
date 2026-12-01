import { z } from "zod";

import {
  ACCESS,
  ACCESS_MODULE_KEYS,
  fitLevel,
  moduleByKey,
  ROLE_SCOPE,
} from "./modules";

export const roleFormSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  name: z.string().trim().min(1, "Name the role").max(100),
  description: z.string().trim().max(255).optional().default(""),
  scope: z.enum([
    ROLE_SCOPE.ALL,
    ROLE_SCOPE.ROOMS,
    ROLE_SCOPE.ASSIGNED,
    ROLE_SCOPE.OWN_CHILDREN,
    ROLE_SCOPE.NONE,
  ]),
  /** Module key → level. Keys the app does not know are refused. */
  access: z
    .record(
      z.string(),
      z.enum([ACCESS.NONE, ACCESS.READ, ACCESS.WRITE, ACCESS.ADMIN]),
    )
    .refine(
      (access) =>
        Object.keys(access).every((key) => ACCESS_MODULE_KEYS.has(key)),
      "That screen is not one a role can be given.",
    )
    .refine(
      (access) => Object.values(access).some((level) => level !== ACCESS.NONE),
      "A role with no access to anything cannot be used.",
    )
    /* A level a screen does not offer (Write on the Dashboard) is saved as the
       nearest one below it. */
    .transform((access) =>
      Object.fromEntries(
        Object.entries(access).map(([key, level]) => [
          key,
          fitLevel(moduleByKey(key), level),
        ]),
      ),
    ),
});

export type RoleFormInput = z.infer<typeof roleFormSchema>;
