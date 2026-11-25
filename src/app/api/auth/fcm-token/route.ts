import { z } from "zod";

import { getBearerUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";

export const dynamic = "force-dynamic";

const tokenSchema = z.object({
  fcm_token: z.string().trim().min(1).max(4096),
  device_type: z.enum(["android", "ios", "web"]).optional().nullable(),
});

/**
 * POST /api/auth/fcm-token — this device wants the school's notifications.
 *
 * A port of the legacy `store-fcm-token`. The same token is claimed by exactly
 * one person: phones get handed over, and a token left on the previous owner
 * would send one family's child to another family's phone — so any older row
 * for this token is removed before it is written again.
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const parsed = tokenSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return validationError(parsed.error);

  const { fcm_token, device_type } = parsed.data;
  const now = new Date();

  await db.$transaction(async (tx) => {
    await tx.user_fcm_tokens.deleteMany({
      where: { fcm_token, NOT: { user_id: user.id } },
    });

    const existing = await tx.user_fcm_tokens.findFirst({
      where: { fcm_token, user_id: user.id },
    });

    if (existing) {
      await tx.user_fcm_tokens.update({
        where: { id: existing.id },
        data: { device_type: device_type ?? null, updated_at: now },
      });
    } else {
      await tx.user_fcm_tokens.create({
        data: {
          user_id: user.id,
          fcm_token,
          device_type: device_type ?? null,
          created_at: now,
          updated_at: now,
        },
      });
    }
  });

  return jsonOk(null, "FCM token saved successfully");
});

/**
 * DELETE /api/auth/fcm-token — signing out on this device.
 *
 * Without it the phone goes on receiving a school's notifications after the
 * person who was signed in has left it.
 */
export const DELETE = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const parsed = tokenSchema
    .pick({ fcm_token: true })
    .safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return validationError(parsed.error);

  await db.user_fcm_tokens.deleteMany({
    where: { fcm_token: parsed.data.fcm_token, user_id: user.id },
  });
  return jsonOk(null, "FCM token removed");
});
