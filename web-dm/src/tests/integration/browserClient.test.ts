import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", { location: { protocol: "http:", hostname: "localhost", href: "http://localhost:5173/" } });
  vi.stubGlobal("localStorage", { getItem: () => "test-token" });
});
afterEach(() => vi.unstubAllGlobals());

for (const status of [400, 401, 403, 409, 429]) it(`does not retry HTTP ${status} in JSON or binary requests`, async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ message: "Rejected", code: "conflict" }), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  const { api, apiBlob } = await import("@beholden/shared/api/browserClient");
  for (const request of [api, apiBlob]) {
    fetch.mockClear();
    await expect(request("/api/test", { method: "POST" })).rejects.toMatchObject({ status, code: "conflict" });
    expect(fetch).toHaveBeenCalledTimes(1);
  }
});

it("does not replay a committed write after an ambiguous network failure", async () => {
  let writes = 0;
  const fetch = vi.fn(async () => { writes++; throw new TypeError("Response connection lost"); });
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("@beholden/shared/api/browserClient");
  await expect(api("/api/test", { method: "POST" })).rejects.toThrow("Your change may have saved. Reload and check before trying again.");
  expect(writes).toBe(1);
});

it("does not send failed reads to another local server", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response("proxy", { status: 502 }));
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("@beholden/shared/api/browserClient");
  await expect(api("/api/test")).rejects.toMatchObject({ status: 502 });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0]?.[0]).toBe("/api/test");
  fetch.mockReset().mockRejectedValue(new TypeError("Network failed"));
  await expect(api("/api/test")).rejects.toThrow("Network failed");
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockReset().mockRejectedValue(new DOMException("Aborted", "AbortError"));
  await expect(api("/api/test")).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

 it("resolves uploaded images against the consolidated service, preserving external pictures", async () => {
  const { resolveAssetUrl } = await import("@beholden/shared/api/browserClient");
  for (const mount of ["campaign", "player", "character", "binder-mortal", "binder-deity"]) {
    expect(resolveAssetUrl(`https://retired.example/${mount}-images/id.webp?v=42`)).toBe(`/${mount}-images/id.webp?v=42`);
  }
  expect(resolveAssetUrl("https://images.example/portrait.webp")).toBe("https://images.example/portrait.webp");
});
