import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { existingAccountSchema } from "@/features/auth/schemas";
import { accountAcrossTheLineFrom } from "@/features/auth/services/linked-accounts.service";

/**
 * POST /api/auth/existing-account — who this person already is at the school.
 *
 * Asked by the two forms that open a new record of a person: the parent sheet in
 * add-student, and the staff sheet. A guardian being typed in may already be on
 * the payroll and a new member of staff may already have children on the roll —
 * nothing said so, and the school quietly ended up holding two unconnected
 * records of one person.
 *
 * It is a statement, not a check: the answer is shown under the field and the
 * form saves either way. `data.account` is null when there is nobody, which is
 * the ordinary case and not an error.
 *
 * The school's own — the office and teachers, never a family. A parent could
 * otherwise ask the server who holds any phone number they liked. For the same
 * reason the reply carries a name and a role and nothing else: no number, no
 * address, nothing the caller did not already have.
 *
 * POST rather than GET because the question *is* a phone number, and a query
 * string ends up in every access log it passes through.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "staff",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = existingAccountSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const account = await accountAcrossTheLineFrom(parsed.data.adding, {
    phone: parsed.data.phone,
    email: parsed.data.email || null,
  });
  return jsonOk({ account }, "OK");
});
