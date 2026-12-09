// Pure safety rules for what the browser agent may do on its own. No server imports, so they are easy to test.

/** Actions with real-world consequences. A click matching one of these is held for the user's approval. */
const CONSEQUENTIAL = /\b(submit|send|pay|payment|purchase|buy|checkout|check out|place (?:an? )?order|order now|confirm|book|reserve|delete|remove|cancel|close account|transfer|withdraw|donate|subscribe|sign up|register|apply|post|publish|agree|accept|authori[sz]e|complete)\b/i;

/** Returns the word that makes this click consequential, or null when it looks safe. Fails closed on the label it is given. */
export function consequentialAction(label: string): string | null {
  return label.match(CONSEQUENTIAL)?.[1]?.toLowerCase() ?? null;
}

export type SecretKind = "password" | "code" | "card" | "other";
const SECRET_FIELD = /(pass(?:word|code|phrase)?|\bpin\b|cvv|cvc|card\s*(?:number|no)|security code|\botp\b|one[- ]time|verification code|2fa|auth(?:enticator)? code|secret|\biban\b|account number)/i;
const CARD_LIKE = /\b(?:\d[ -]?){13,19}\b/;

/** Passwords, PINs, one-time codes and card details are never typed by the agent: the user takes over instead. */
export function secretField(target: string, text: string): SecretKind | null {
  const m = target.match(SECRET_FIELD)?.[1]?.toLowerCase();
  if (m) {
    if (/pass|pin|secret/.test(m)) return "password";
    if (/otp|one|verification|2fa|auth/.test(m)) return "code";
    return "card";
  }
  return CARD_LIKE.test(text) ? "card" : null;
}

export const HANDOVER_FOR_SECRET: Record<SecretKind, "login" | "2fa" | "other"> = { password: "login", code: "2fa", card: "other", other: "other" };

/** Month start (UTC) used to total browser spend against the monthly cap. */
export function monthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}
