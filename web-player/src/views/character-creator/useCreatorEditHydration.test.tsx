// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useCreatorEditHydration } from "./useCreatorEditHydration";
import { initForm, resolvedScores, withPreservedAbilityBonuses, type FormState } from "./utils/CharacterCreatorFormUtils";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), identity: vi.fn() }));
vi.mock("@/services/actorApi", () => ({ fetchMyCharacter: mocks.fetch }));
vi.mock("@/services/api", () => ({ api: mocks.identity }));

it.each([
  { label: "linked biography", identity: { backstory: "Binder biography" }, biography: "Binder biography" },
  { label: "empty linked biography", identity: { backstory: null }, biography: "" },
  { label: "no linked identity", identity: null, biography: "Legacy biography" },
])("hydrates scoped primary choices without adopting secondary legacy choices ($label)", async ({ identity, biography }) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.identity.mockReset();
  if (identity) mocks.identity.mockResolvedValue(identity);
  else mocks.identity.mockRejectedValue({ status: 404 });
  const scoped = {
    imported: { chosenSpells: ["bless"], chosenCantrips: [], chosenInvocations: [] },
    secondary: { chosenSpells: ["shield"] },
  };
  mocks.fetch.mockResolvedValue({ id: "hero", name: "Hero", className: "Cleric", level: 10,
    characterData: { classes: [{ id: "imported", classId: "cleric", level: 8 }, { id: "secondary", classId: "wizard", level: 2 }],
      biography: "Legacy biography",
      chosenSpells: ["shield"], chosenCantrips: ["wizard-cantrip"], classSpellSelections: scoped,
      chosenLevelUpFeats: [
        { level: 8, classEntryId: "imported", classLevel: 8, characterLevel: 10, type: "asi", abilityBonuses: { wis: 2 } },
        { level: 2, classEntryId: "secondary", classLevel: 2, characterLevel: 9, type: "feat", featId: "observant" },
        { level: 4, type: "feat", featId: "legacy-ambiguous" },
      ],
      chosenFeatOptions: {
        "levelupfeat:10:primary-feat:choice": ["primary-option"],
        "levelupfeat:9:observant:choice": ["secondary-option"],
        "levelupfeat:4:legacy-ambiguous:choice": ["legacy-option"],
      } },
  });
  const hydrated = vi.fn();
  const root = createRoot(document.createElement("div"));
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => initForm(null, new URLSearchParams()));
    const [, setLoading] = React.useState(true);
    const initialCampaignIdsRef = React.useRef<string[]>([]);
    form = value;
    useCreatorEditHydration({ editId: "hero", setForm, setEditLoading: setLoading, initialCampaignIdsRef, onHydrated: hydrated });
    return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect(mocks.identity).toHaveBeenCalledWith("/api/me/characters/hero/binder-identity");
    expect(form.biography).toBe(biography);
    expect(form.chosenSpells).toEqual(["bless"]);
    expect(form.chosenCantrips).toEqual([]);
    expect(form.classes).toEqual([{ id: "imported", classId: "cleric", level: 8 }, { id: "secondary", classId: "wizard", level: 2 }]);
    expect(form.chosenLevelUpFeats).toEqual([expect.objectContaining({ level: 8, classEntryId: "imported", characterLevel: 10 })]);
    // The fixture's primary record is an ASI, so an unrelated key is retained as inert data.
    expect(form.chosenFeatOptions["levelupfeat:10:primary-feat:choice"]).toEqual(["primary-option"]);
    expect(hydrated).toHaveBeenCalledWith(expect.objectContaining({
      existingClassSpellSelections: scoped,
      preservedLevelUpFeats: [
        expect.objectContaining({ level: 2, classEntryId: "secondary", featId: "observant" }),
        expect.objectContaining({ level: 4, featId: "legacy-ambiguous" }),
      ],
      preservedLevelUpFeatOptions: {
        "levelupfeat:9:observant:choice": ["secondary-option"],
        "levelupfeat:4:legacy-ambiguous:choice": ["legacy-option"],
      },
    }));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each([
  { label: "saved", saved: { chosenBgSkills: ["Insight"], chosenBgTools: ["Drum"], chosenBgLanguages: [] }, unsaved: false },
  { label: "from before they were stored", saved: {}, unsaved: true },
])("reloads background picks and the original species and background ($label)", async ({ saved, unsaved }) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.identity.mockReset().mockRejectedValue({ status: 404 });
  mocks.fetch.mockResolvedValue({ id: "hero", name: "Hero", className: "Cleric", level: 1, characterData: { raceId: "orc", bgId: "custom", ...saved } });
  const hydrated = vi.fn();
  const root = createRoot(document.createElement("div"));
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => initForm(null, new URLSearchParams()));
    const [, setLoading] = React.useState(true);
    const initialCampaignIdsRef = React.useRef<string[]>([]);
    form = value;
    useCreatorEditHydration({ editId: "hero", setForm, setEditLoading: setLoading, initialCampaignIdsRef, onHydrated: hydrated });
    return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect(form).toMatchObject({ chosenBgSkills: [], chosenBgTools: [], chosenBgLanguages: [], ...saved });
    expect(hydrated).toHaveBeenCalledWith(expect.objectContaining({ original: { raceId: "orc", bgId: "custom" }, backgroundChoicesUnsaved: unsaved }));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("O12: secondary-class Constitution is present in the hydrated editor's HP review key", async () => {
  mocks.identity.mockRejectedValue({ status: 404 });
  mocks.fetch.mockResolvedValue({ id: "hero", name: "Multiclass", className: "Fighter", level: 8, hpMax: 64, hpCurrent: 60, strScore: 14, dexScore: 12, conScore: 16, intScore: 10, wisScore: 10, chaScore: 10, characterData: { classes: [{ id: "fighter", classId: "fighter", level: 4 }, { id: "barbarian", classId: "barbarian", level: 4 }], abilityMethod: "rolled", rolledScores: { str: 14, dex: 12, con: 15, int: 10, wis: 10, cha: 10 }, chosenLevelUpFeats: [{ type: "asi", level: 4, classEntryId: "barbarian", classLevel: 4, characterLevel: 8, abilityBonuses: { con: 1, dex: 1 } }] } });
  const hydrated = vi.fn(), root = createRoot(document.createElement("div")); let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => initForm(null, new URLSearchParams())); form = value;
    const initialCampaignIdsRef = React.useRef<string[]>([]);
    const [, setLoading] = React.useState(true);
    useCreatorEditHydration({ editId: "hero", setForm, setEditLoading: setLoading, initialCampaignIdsRef, onHydrated: hydrated }); return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    const summary = hydrated.mock.calls.at(-1)![0];
    const bonuses = withPreservedAbilityBonuses({}, summary.preservedLevelUpFeats);
    const scores = resolvedScores(form, bonuses, {}, {}, []);
    expect(scores.con).toBe(16);
    expect(JSON.stringify([form.classId, form.level, scores.con])).toBe(summary.hpBuildKey);
  } finally { await act(async () => root.unmount()); }
});

it("reports a failed load and retries without treating the character as a beta save", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.fetch.mockReset().mockRejectedValueOnce(new Error("Connection lost")).mockResolvedValue({ id: "hero", name: "Hero", characterData: {} });
  mocks.identity.mockReset().mockRejectedValue({ status: 404 });
  const hydrated = vi.fn(), root = createRoot(document.createElement("div"));
  let state!: ReturnType<typeof useCreatorEditHydration>;
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => initForm(null, new URLSearchParams()));
    const [, setLoading] = React.useState(true);
    const initialCampaignIdsRef = React.useRef<string[]>([]);
    form = value;
    state = useCreatorEditHydration({ editId: "hero", setForm, setEditLoading: setLoading, initialCampaignIdsRef, onHydrated: hydrated });
    return null;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect(state.error).toBe("Connection lost");
    expect(hydrated).not.toHaveBeenCalled();
    await act(async () => state.retry());
    expect(state.error).toBeNull();
    expect(form.characterName).toBe("Hero");
    expect(hydrated).toHaveBeenCalledTimes(1);
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});

it("ignores a previous character's late load after switching characters", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let finish!: (value: unknown) => void;
  mocks.fetch.mockReset().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({ id: "second", name: "Second", characterData: {} });
  mocks.identity.mockReset().mockRejectedValue({ status: 404 });
  const hydrated = vi.fn(), root = createRoot(document.createElement("div"));
  let form!: FormState;
  function Harness({ id }: { id: string }) {
    const [value, setForm] = React.useState(() => initForm(null, new URLSearchParams()));
    const [, setLoading] = React.useState(true);
    const initialCampaignIdsRef = React.useRef<string[]>([]);
    form = value;
    useCreatorEditHydration({ editId: id, setForm, setEditLoading: setLoading, initialCampaignIdsRef, onHydrated: hydrated });
    return null;
  }
  try {
    await act(async () => root.render(<Harness id="first" />));
    await act(async () => root.render(<Harness id="second" />));
    await act(async () => finish({ id: "first", name: "First", characterData: {} }));
    expect(form.characterName).toBe("Second");
    expect(hydrated).toHaveBeenCalledTimes(1);
    expect(mocks.identity).toHaveBeenCalledTimes(1);
  } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
});
