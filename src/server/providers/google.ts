import { AppError } from "~/lib/errors";
import type { GoogleProfileLike, GoogleProvider } from "./types";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export interface GoogleConfig { clientId: string; clientSecret: string; redirectUri: string }

/**
 * Google sign-in with the OpenID Connect code flow, PKCE, state and nonce. The ID token comes straight from Google's
 * token endpoint over TLS, so its signature check can be skipped (OpenID Connect Core 3.1.3.7); its issuer, audience,
 * expiry and nonce are still checked.
 */
export class LiveGoogle implements GoogleProvider {
  constructor(private cfg: GoogleConfig, private fetchFn: typeof fetch = fetch, private now: () => Date = () => new Date()) {}

  authUrl(p: { state: string; nonce: string; codeChallenge: string }) {
    const q = new URLSearchParams({
      client_id: this.cfg.clientId,
      redirect_uri: this.cfg.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: p.state,
      nonce: p.nonce,
      code_challenge: p.codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return `${AUTH_URL}?${q}`;
  }

  async exchange(p: { code: string; codeVerifier: string; nonce: string }): Promise<GoogleProfileLike> {
    const res = await this.fetchFn(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code: p.code, client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, redirect_uri: this.cfg.redirectUri, grant_type: "authorization_code", code_verifier: p.codeVerifier }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new AppError("google_failed", "Google sign-in did not complete. Please try again.", 502);
    const { id_token: idToken } = (await res.json()) as { id_token?: string };
    const claims = idToken ? decodeJwtPayload(idToken) : null;
    if (!claims) throw new AppError("google_failed", "Google sign-in did not complete. Please try again.", 502);
    const nowSec = Math.floor(this.now().getTime() / 1000);
    const audOk = Array.isArray(claims.aud) ? claims.aud.includes(this.cfg.clientId) : claims.aud === this.cfg.clientId;
    if (!ISSUERS.has(String(claims.iss)) || !audOk || typeof claims.exp !== "number" || claims.exp < nowSec || claims.nonce !== p.nonce || typeof claims.sub !== "string" || typeof claims.email !== "string") {
      throw new AppError("google_failed", "Google sign-in could not be checked. Please try again.", 502);
    }
    return { sub: claims.sub, email: claims.email, name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : claims.email.split("@")[0], emailVerified: claims.email_verified === true || claims.email_verified === "true" };
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try { return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>; } catch { return null; }
}
