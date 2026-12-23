import type { Credentials } from './supermarket-port';

export const EMAIL_REQUIRED = 'Enter your email';
export const PASSWORD_REQUIRED = 'Enter your password';

export type CredentialsCheck = { ok: true; credentials: Credentials } | { ok: false; errors: { email?: string; password?: string } };

/** D2: the email is trimmed and must not be empty; the password must not be empty. The shape of the email is not checked. */
export function validateCredentials(email: string, password: string): CredentialsCheck {
  const trimmed = email.trim();
  const errors: { email?: string; password?: string } = {};
  if (!trimmed) errors.email = EMAIL_REQUIRED;
  if (!password) errors.password = PASSWORD_REQUIRED;
  if (errors.email !== undefined || errors.password !== undefined) return { ok: false, errors };
  return { ok: true, credentials: { email: trimmed, password } };
}
