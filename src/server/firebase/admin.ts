import "server-only";

/**
 * Firebase Admin bootstrap (Phase 9). Initializes a single Admin app from env-provided service
 * account credentials — never from a committed JSON file (CLAUDE.md §13: secrets live in env).
 * When credentials are absent the app is simply not configured, and every dependent integration
 * (FCM push, Firestore chat) degrades to a logged no-op so the rest of the platform runs locally
 * without Firebase. The legacy committed service-account JSON and dev collections were NOT carried
 * over.
 */
import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";

import { env } from "@/config/env";

const APP_NAME = "super-school";

let warned = false;

/** True when all three service-account fields are present. */
export function isFirebaseConfigured(): boolean {
  return Boolean(
    env.FIREBASE_PROJECT_ID &&
    env.FIREBASE_CLIENT_EMAIL &&
    env.FIREBASE_PRIVATE_KEY,
  );
}

/** The initialized Admin app, or null when Firebase is not configured. */
export function getFirebaseApp(): App | null {
  if (!isFirebaseConfigured()) {
    if (!warned) {
      warned = true;
      console.warn(
        "[firebase] credentials not configured — FCM push and Firestore chat are disabled.",
      );
    }
    return null;
  }

  const existing = getApps().find((a) => a.name === APP_NAME);
  if (existing) return existing;
  // A bare getApp guard in case of a name race during HMR.
  try {
    return getApp(APP_NAME);
  } catch {
    /* not yet created — fall through to initialize */
  }

  return initializeApp(
    {
      credential: cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        // .env stores the PEM with literal "\n"; restore real newlines.
        privateKey: env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
      }),
    },
    APP_NAME,
  );
}
