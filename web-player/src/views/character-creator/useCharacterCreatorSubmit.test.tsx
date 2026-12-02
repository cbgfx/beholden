// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { useCharacterCreatorSubmit } from "./useCharacterCreatorSubmit";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
import { initForm, type FormState } from "./utils/CharacterCreatorFormUtils";
import type { ProgressionRequirement } from "@beholden/shared/domain/progressionRequirements";

const mocks = vi.hoisted(() => ({ create: vi.fn(), fetch: vi.fn(), build: vi.fn(), api: vi.fn(), identity: vi.fn() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/services/actorApi", () => ({ createMyCharacter: mocks.create, fetchMyCharacter: mocks.fetch }));
vi.mock("@/services/api", () => ({ api: (path: string, ...args: unknown[]) => path.endsWith("/binder-identity") ? mocks.identity(path, ...args) : mocks.api(path, ...args), jsonInit: (method: string, body: unknown) => ({ method, body }) }));
vi.mock("./creatorSubmission", () => ({ buildCreatorSubmissionBody: mocks.build }));

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  mocks.create.mockReset();
  mocks.fetch.mockReset();
  mocks.build.mockReset();
  mocks.api.mockReset();
  mocks.identity.mockReset().mockResolvedValue(null);
});

it("keeps the creation token in the URL so a refreshed draft retries idempotently", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const form = { ...initForm(null, new URLSearchParams()), characterName: "Diego", ruleset: "5.5e" as const, age: "30", gender: "male" };
  mocks.build.mockResolvedValue({ body: { level: 1 } });
  mocks.create.mockResolvedValue({ id: "diego" });
  const renderAndSubmit = async () => {
    const root = createRoot(document.createElement("div"));
    let submit!: () => Promise<boolean>;
    function Harness() {
      ({ handleSubmit: submit } = useCharacterCreatorSubmit({ requirements: [], form, classDetail: null, raceDetail: null, bgDetail: null, isEditing: false,
        existingClasses: [], initialCampaignIdsRef: { current: [] }, navigate: vi.fn(), setError: vi.fn() } as unknown as Parameters<typeof useCharacterCreatorSubmit>[0]));
      return null;
    }
    await act(async () => root.render(<Harness />));
    await act(async () => { await submit(); });
    await act(async () => root.unmount());
  };
  try {
    await renderAndSubmit();
    const firstToken = new URL(window.location.href).searchParams.get("creationToken");
    await renderAndSubmit();
    expect(firstToken).toBeTruthy();
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ creationToken: firstToken });
    expect(mocks.create.mock.calls[1]?.[0]).toMatchObject({ creationToken: firstToken });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("the submission callback enforces the displayed gate, including failed/loading states", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const setError = vi.fn();
  const navigate = vi.fn();
  let submit!: () => Promise<boolean>;
  const form = { ...initForm(null, new URLSearchParams()), characterName: "Diego", ruleset: "5.5e" as const, age: "30", gender: "male" };
  function Harness({ state }: { state: ProgressionRequirement["state"] }) {
    ({ handleSubmit: submit } = useCharacterCreatorSubmit({
      requirements: [{ id: "feat-spell", state, message: "Complete feat spell", step: 8 }],
      form, classDetail: null, raceDetail: null, bgDetail: null, isEditing: false,
      existingClasses: [], initialCampaignIdsRef: { current: [] }, navigate, setError,
    } as unknown as Parameters<typeof useCharacterCreatorSubmit>[0]));
    return null;
  }
  try {
    for (const state of ["loading", "failed", "incomplete"] as const) {
      await act(async () => root.render(<Harness state={state} />));
      await act(async () => { expect(await submit()).toBe(false); });
      expect(setError).toHaveBeenLastCalledWith("Complete feat spell");
    }
    expect(mocks.build).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.build.mockResolvedValue({ body: { level: 1 } });
    mocks.create.mockResolvedValue({ id: "diego" });
    await act(async () => root.render(<Harness state="complete" />));
    await act(async () => { expect(await submit()).toBe(true); });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("retries failed follow-up work without creating a second character", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const setError = vi.fn();
  const navigate = vi.fn();
  let submit!: () => Promise<boolean>;
  const form = { ...initForm(null, new URLSearchParams()), characterName: "Diego", ruleset: "5.5e" as const, age: "30", gender: "male", campaignIds: ["campaign"] };
  mocks.build.mockResolvedValue({ body: { level: 1 } });
  mocks.create.mockResolvedValue({ id: "diego" });
  mocks.api.mockRejectedValueOnce(new Error("assignment offline")).mockResolvedValue({});
  function Harness() {
    ({ handleSubmit: submit } = useCharacterCreatorSubmit({
      requirements: [], form, classDetail: null, raceDetail: null, bgDetail: null, isEditing: false,
      existingClasses: [], initialCampaignIdsRef: { current: [] }, navigate, setError,
    } as unknown as Parameters<typeof useCharacterCreatorSubmit>[0]));
    return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    await act(async () => { expect(await submit()).toBe(false); });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenLastCalledWith("Character saved, but a campaign assignment or portrait update failed. Retry to finish those updates.");
    await act(async () => { expect(await submit()).toBe(true); });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.api).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledWith("/characters/diego", { replace: true });
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("does not repeat a completed campaign assignment when portrait upload is retried", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  let submit!: () => Promise<boolean>;
  const form = { ...initForm(null, new URLSearchParams()), characterName: "Diego", ruleset: "5.5e" as const, age: "30", gender: "male", campaignIds: ["campaign"] };
  mocks.build.mockResolvedValue({ body: { level: 1 } });
  mocks.create.mockResolvedValue({ id: "diego" });
  mocks.api.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("portrait offline")).mockResolvedValueOnce({});
  function Harness() {
    ({ handleSubmit: submit } = useCharacterCreatorSubmit({ requirements: [], form, classDetail: null, raceDetail: null, bgDetail: null, isEditing: false,
      portraitFile: new File(["portrait"], "portrait.png", { type: "image/png" }),
      existingClasses: [], initialCampaignIdsRef: { current: [] }, navigate: vi.fn(), setError: vi.fn() } as unknown as Parameters<typeof useCharacterCreatorSubmit>[0]));
    return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    await act(async () => { expect(await submit()).toBe(false); });
    await act(async () => { expect(await submit()).toBe(true); });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.api.mock.calls.filter(([path]) => String(path).endsWith("/assign"))).toHaveLength(1);
    expect(mocks.api.mock.calls.filter(([path]) => String(path).endsWith("/image"))).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each([false, true])("saves Biography to the owned Binder identity (editing: %s)", async (isEditing) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const form = { ...initForm(null, new URLSearchParams()), characterName: "Diego", ruleset: "5.5e" as const, age: "30", gender: "male", biography: "Raised among the stars." };
  mocks.build.mockResolvedValue({ body: { level: 1 } });
  mocks.create.mockResolvedValue({ id: "diego" });
  mocks.api.mockResolvedValue({});
  mocks.identity.mockResolvedValue({ id: "mortal" });
  let submit!: () => Promise<boolean>;
  function Harness() {
    ({ handleSubmit: submit } = useCharacterCreatorSubmit({ requirements: [], form, classDetail: null, raceDetail: null, bgDetail: null, isEditing, editId: isEditing ? "diego" : undefined,
      existingClasses: [], initialCampaignIdsRef: { current: [] }, navigate: vi.fn(), setError: vi.fn() } as unknown as Parameters<typeof useCharacterCreatorSubmit>[0]));
    return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    await act(async () => { expect(await submit()).toBe(true); });
    expect(mocks.identity).toHaveBeenLastCalledWith("/api/me/characters/diego/binder-identity", { method: "PATCH", body: { backstory: form.biography } });
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

const draft = (overrides: Partial<FormState> = {}): FormState =>
  ({ ...initForm(null, new URLSearchParams()), characterName: "Diego", ruleset: "5.5e", age: "30", gender: "male", ...overrides });
async function renderSubmit(form = draft()) {
  const navigate = vi.fn();
  const setError = vi.fn();
  const hook = await renderHook((current: FormState) => useCharacterCreatorSubmit({
    requirements: [], form: current, classDetail: null, raceDetail: null, bgDetail: null, isEditing: false,
    existingClasses: [], initialCampaignIdsRef: { current: [] }, navigate, setError,
  } as unknown as Parameters<typeof useCharacterCreatorSubmit>[0]), form);
  return { hook, navigate, setError };
}

it("leaves the player where they are when a save finishes after they left the creator", async () => {
  mocks.build.mockResolvedValue({ body: { level: 1 } });
  const created = deferred<{ id: string }>();
  mocks.create.mockReturnValue(created.promise);
  const { hook, navigate } = await renderSubmit();
  let saving!: Promise<boolean>;
  await act(async () => { saving = hook.result.handleSubmit(); });
  await hook.unmount();
  created.resolve({ id: "diego" });
  expect(await saving).toBe(true);
  expect(navigate).not.toHaveBeenCalled();
});

it("makes a separate character after being told the earlier one is already in use", async () => {
  mocks.build.mockResolvedValue({ body: { level: 1 } });
  mocks.create.mockRejectedValueOnce(Object.assign(new Error("Already created"), { status: 409, code: "creation-token-used" }))
    .mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue({ id: "second" });
  const { hook, setError } = await renderSubmit();
  for (const expected of [false, false, true]) await act(async () => { expect(await hook.result.handleSubmit()).toBe(expected); });
  expect(setError).toHaveBeenCalledWith("Already created");
  const tokens = mocks.create.mock.calls.map(([body]) => body.creationToken);
  expect(tokens[1]).not.toBe(tokens[0]);
  expect(tokens[2], "a lost reply still retries the same character").toBe(tokens[1]);
  expect(new URL(window.location.href).searchParams.get("creationToken")).toBe(tokens[2]);
});

it("doesn't add a creation token to the next page's address", async () => {
  const { hook } = await renderSubmit();
  window.history.replaceState({}, "", "/characters/diego");
  await hook.rerender(draft({ characterName: "Renamed" }));
  expect(window.location.search).toBe("");
});

it("saves edits made after a campaign assignment failed, using the current revisions", async () => {
  mocks.build.mockResolvedValue({ body: { level: 1, characterData: { inventory: [] } } });
  mocks.create.mockResolvedValue({ id: "diego", updatedAt: 1 });
  mocks.fetch.mockResolvedValue({ id: "diego", updatedAt: 7, inventoryRev: "rev-7" });
  mocks.api.mockRejectedValueOnce(new Error("assignment offline")).mockResolvedValue({});
  const form = draft({ campaignIds: ["campaign"] });
  const { hook } = await renderSubmit(form);
  await act(async () => { expect(await hook.result.handleSubmit()).toBe(false); });
  await hook.rerender({ ...form, characterName: "Renamed" });
  await act(async () => { expect(await hook.result.handleSubmit()).toBe(true); });
  expect(mocks.create).toHaveBeenCalledTimes(1);
  expect(mocks.api).toHaveBeenCalledWith("/api/me/characters/diego", {
    method: "PUT", body: expect.objectContaining({ expectedCharacterRevision: 7, expectedInventoryRev: "rev-7" }),
  });
});
