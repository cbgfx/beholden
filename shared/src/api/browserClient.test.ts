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
  const { api, apiBlob } = await import("./browserClient");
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
  const { api } = await import("./browserClient");
  await expect(api("/api/test", { method: "POST" })).rejects.toThrow("Your change may have saved. Reload and check before trying again.");
  expect(writes).toBe(1);
});

it("does not send failed reads to another local server", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response("proxy", { status: 502 }));
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("./browserClient");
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
  const { resolveAssetUrl } = await import("./browserClient");
  for (const mount of ["campaign", "player", "character", "binder-mortal", "binder-deity"]) {
    expect(resolveAssetUrl(`https://retired.example/${mount}-images/id.webp?v=42`)).toBe(`/${mount}-images/id.webp?v=42`);
  }
  expect(resolveAssetUrl("https://images.example/portrait.webp")).toBe("https://images.example/portrait.webp");
});

for (const format of ["object", "headers", "tuples"] as const) it(`preserves ${format} request headers and adds CSRF proof`, async () => {
  const fetch = vi.fn(async () => new Response('{"ok":true}', { headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("./browserClient");
  const headers: HeadersInit = format === "headers"
    ? new Headers({ "Content-Type": "application/json", "X-Custom": "kept" })
    : format === "tuples"
      ? [["Content-Type", "application/json"], ["X-Custom", "kept"]]
      : { "Content-Type": "application/json", "X-Custom": "kept" };
  await api("/api/test", { method: "PUT", headers, body: "{}" });
  const sent = new Headers((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers);
  expect(sent.get("content-type")).toBe("application/json");
  expect(sent.get("x-custom")).toBe("kept");
  expect(sent.get("x-beholden-csrf")).toBe("test-token");
});

it("does not share in-flight reads across account changes", async () => {
  let proof = "account-one";
  vi.stubGlobal("localStorage", { getItem: () => proof });
  const finishes: Array<(response: Response) => void> = [];
  const fetch = vi.fn(() => new Promise<Response>(resolve => finishes.push(resolve)));
  vi.stubGlobal("fetch", fetch);
  const { apiCoalesced } = await import("./browserClient");
  const first = apiCoalesced<{ owner: string }>("/api/private");
  expect(apiCoalesced("/api/private")).toBe(first);
  proof = "account-two";
  const second = apiCoalesced<{ owner: string }>("/api/private");
  expect(second).not.toBe(first);
  expect(fetch).toHaveBeenCalledTimes(2);
  finishes[0](new Response('{"owner":"one"}', { headers: { "content-type": "application/json" } }));
  finishes[1](new Response('{"owner":"two"}', { headers: { "content-type": "application/json" } }));
  expect(await first).toEqual({ owner: "one" });
  expect(await second).toEqual({ owner: "two" });
});

it("does not invalidate a newer session when an old request returns 401", async () => {
  let proof = "old-session";
  vi.stubGlobal("localStorage", { getItem: () => proof });
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  let finish!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
  const { api } = await import("./browserClient");
  const request = api("/api/private");
  proof = "new-session";
  finish(new Response('{"message":"Expired"}', { status: 401, headers: { "content-type": "application/json" } }));
  await expect(request).rejects.toMatchObject({ status: 401 });
  expect(dispatchEvent).not.toHaveBeenCalled();
});

for (const status of [403, 404, 502]) it(`identifies the failing save endpoint when HTTP ${status} returns HTML`, async () => {
  const fetch = vi.fn(async () => new Response("<!DOCTYPE html><html>Gateway error</html>", { status, headers: { "content-type": "text/html" } }));
  vi.stubGlobal("fetch", fetch);
  const { api } = await import("./browserClient");
  const path = "/api/binders/binder/mortals/mortal";
  await expect(api(path, { method: "PATCH", body: JSON.stringify({ notes: "Unsaved backstory" }) })).rejects.toMatchObject({
    status, code: "unexpected-api-response", message: expect.stringContaining(`HTTP ${status}; PATCH ${path}`),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("reports saving until the actual response is decoded and reports failures instead of success", async () => {
  const events: Array<{ phase: string }> = [];
  vi.stubGlobal("window", { dispatchEvent: (event: CustomEvent) => { events.push(event.detail); } });
  let resolve!: (value: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(done => { resolve = done; })));
  const { api } = await import("./browserClient");
  const save = api("/api/notes/note", { method: "PUT", body: "{}" });
  expect(events.map(event => event.phase)).toEqual(["saving"]);
  resolve(new Response('{"ok":true}', { headers: { "content-type": "application/json" } }));
  await save;
  expect(events.map(event => event.phase)).toEqual(["saving", "saved"]);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<!DOCTYPE html><html>offline</html>", { status: 502, headers: { "content-type": "text/html" } })));
  await expect(api("/api/notes/note", { method: "PUT", body: "{}" })).rejects.toMatchObject({ status: 502 });
  expect(events.map(event => event.phase)).toEqual(["saving", "saved", "saving", "failed"]);
});

it("keeps all transports on the configured installation and rejects redirects", async () => {
  const fetch = vi.fn(async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetch);
  const { api, apiRaw, apiBlob } = await import("./browserClient");
  for (const send of [api, apiRaw, apiBlob]) {
    for (const path of ["https://external.example/path", "//external.example/path", "/\\external.example/path"]) {
      await expect(send(path, { method: "POST" })).rejects.toThrow("outside");
    }
  }
  expect(fetch).not.toHaveBeenCalled();
  await api("/api/test", { redirect: "follow" });
  expect(fetch).toHaveBeenCalledWith("/api/test", expect.objectContaining({ redirect: "error" }));
});
