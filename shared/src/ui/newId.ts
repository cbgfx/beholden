/**
 * A new random id.
 *
 * `crypto.randomUUID` only exists on secure pages, and Beholden is often opened over a plain LAN
 * address. `getRandomValues` works on both.
 */
export function newId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
