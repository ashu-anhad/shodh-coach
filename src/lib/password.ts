// Password policy (SEC-02): at least 10 characters, not a common password, not your email.
const COMMON = new Set([
  "password12", "password123", "password1234", "password12345", "passw0rd123", "admin12345", "welcome123",
  "welcome1234", "letmein123", "changeme123", "iloveyou123", "qwerty12345", "qwertyuiop", "1234567890",
  "0123456789", "abcd123456", "shodhcoach", "shodhcoach123", "test123456", "123456789a",
]);

export const PASSWORD_MIN = 10;

/** Returns a message if the password is not acceptable, otherwise null. */
export function passwordProblem(password: string, email?: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > 128) return "Use at most 128 characters.";
  const lowered = password.toLowerCase();
  if (COMMON.has(lowered)) return "That password is too common. Choose a less guessable one.";
  if (email && (lowered === email.toLowerCase() || lowered === email.toLowerCase().split("@")[0])) {
    return "Your password can't be the same as your email.";
  }
  return null;
}

/** 0 (empty) to 4 (strong): a hint for the sign-up form, not a security control. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= PASSWORD_MIN) score += 1;
  if (password.length >= 14) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 4) as 0 | 1 | 2 | 3 | 4;
}
