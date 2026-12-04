export {
  resolveAssetUrl,
  apiBlob,
} from "@beholden/shared/api/browserClient";
import { api as baseApi, CSRF_STORAGE_KEY, jsonInit as baseJsonInit } from "@beholden/shared/api/browserClient";
import { encodeCharacterBuildMutation } from "@beholden/shared/domain/characterBuildCommands";

export function jsonInit(method: string, body: unknown): RequestInit {
  return baseJsonInit(method, encodeCharacterBuildMutation(body));
}

// Catalogs and details are shared by the home page's character evaluators. Keep
// one in-flight read per URL and a short-lived result, never across sessions.
const compendiumReads = new Map<string, { expires: number; promise: Promise<unknown> }>();
let sessionScope: string | null | undefined;
export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const scope = typeof localStorage === "undefined" ? null : localStorage.getItem(CSRF_STORAGE_KEY);
  if (scope !== sessionScope) { compendiumReads.clear(); sessionScope = scope; }
  const compendium = path.startsWith("/api/compendium/");
  const method = (init?.method ?? "GET").toUpperCase();
  // These POST endpoints perform lookups only. Their body is part of the key;
  // treating them as mutations would invalidate every row's catalog reads.
  const lookup = method === "POST" && ["/api/compendium/feats/lookup", "/api/compendium/items/lookup", "/api/spells/lookup"].includes(path) && typeof init?.body === "string";
  const catalog = compendium || path.startsWith("/api/spells/search?") || path.startsWith("/api/class-talents/search?");
  const read = method === "GET" && catalog || lookup;
  const cacheKey = `${method}:${path}:${lookup ? init!.body : ""}`;
  if (!read || init?.signal) {
    if (compendium && method !== "GET" && !lookup) compendiumReads.clear();
    return baseApi<T>(path, init);
  }
  const cached = compendiumReads.get(cacheKey);
  if (cached && cached.expires > Date.now()) return structuredClone(await cached.promise) as T;
  const entry = { expires: Infinity, promise: baseApi<T>(path, init) as Promise<unknown> };
  compendiumReads.delete(cacheKey);
  compendiumReads.set(cacheKey, entry);
  if (compendiumReads.size > 256) compendiumReads.delete(compendiumReads.keys().next().value!);
  try {
    const result = await entry.promise;
    entry.expires = Date.now() + 30_000;
    return structuredClone(result) as T;
  }
  catch (error) { if (compendiumReads.get(cacheKey) === entry) compendiumReads.delete(cacheKey); throw error; }
}
