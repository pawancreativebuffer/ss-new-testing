import "server-only";

/**
 * Password hashing/verification.
 *
 * The legacy DB stores bcrypt `$2y$` hashes (Laravel `Hash::make`). `bcryptjs` verifies
 * `$2y$`/`$2a$`/`$2b$` interchangeably, so existing users authenticate without a reset.
 * We use `bcryptjs` (pure JS) to avoid native build issues on Windows.
 */
import bcrypt from "bcryptjs";

const SALT_ROUNDS = 12;

/** Verify a plaintext password against a stored bcrypt hash. */
export async function verifyPassword(
  plain: string,
  hash: string | null | undefined,
): Promise<boolean> {
  if (!plain || !hash) return false;
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

/** Hash a new password (for resets / new accounts). Produces a `$2b$` hash. */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}
