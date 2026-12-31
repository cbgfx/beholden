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

/** Opens a stored character in the editor and returns the form the player would see. */
async function openEditor(character: Record<string, unknown>, characterData: Record<string, unknown>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.identity.mockReset().mockRejectedValue({ status: 404 });
  mocks.fetch.mockReset().mockResolvedValue({ id: "hero", name: "Hero", className: "Fighter", ruleset: "5.5e", level: 1, characterData, ...character });
  const summary = vi.fn();
  const root = createRoot(document.createElement("div"));
  const blank = initForm(null, new URLSearchParams());
  let form!: FormState;
  function Harness() {
    const [value, setForm] = React.useState(() => blank);
    const [, setLoading] = React.useState(true);
    const initialCampaignIdsRef = React.useRef<string[]>([]);
    form = value;
    useCreatorEditHydration({ editId: "hero", setForm, setEditLoading: setLoading, initialCampaignIdsRef, onHydrated: summary });
    return null;
  }
  try { await act(async () => root.render(<Harness />)); } finally { await act(async () => root.unmount()); vi.unstubAllGlobals(); }
  return { form, blank, summary: summary.mock.calls[0]![0] };
}

// Anything the editor fails to load is lost for good on the next save, so every stored choice is
// checked, each with a value of its own.
it("loads every stored choice back into the form", async () => {
  const sameName = {
    chosenOptionals: ["Optional"], chosenClassFeatIds: { style: "f_archery" }, chosenRaceSkills: ["Perception"], chosenRaceLanguages: ["Elvish"],
    chosenRaceTools: ["Drum"], chosenRaceFeatId: "f_alert", chosenRaceSize: "Small", chosenRaceSpellAbility: "wis", chosenRaceAbilityChoices: ["str"],
    raceAbilityMode: "even", raceAbilityBonuses: { str: 1, dex: 1 }, chosenSkills: ["Athletics"], chosenBgSkills: ["Insight"], chosenBgTools: ["Dice Set"],
    chosenBgLanguages: ["Dwarvish"], chosenBgOriginFeatId: "f_tough", chosenClassLanguages: ["Giant"], chosenClassTools: ["Lute"],
    chosenClassEquipmentOption: "B", chosenBgEquipmentOption: "A", chosenFeatOptions: { "bg:f_tough:x": ["y"] }, chosenFeatureChoices: { order: ["Magician"] },
    chosenWeaponMasteries: ["Longsword"], bgAbilityMode: "even", bgAbilityBonuses: { str: 1, dex: 1, con: 1 },
    abilityMethod: "rolled", rolledScores: { str: 17, dex: 11, con: 12, int: 9, wis: 8, cha: 6 },
    alignment: "Neutral Good", biography: "Story", hair: "Red", skin: "Pale", weight: "150 lb", gender: "Other",
  };
  const { form, blank } = await openEditor(
    { level: 6, hpMax: 52, ac: 17, speed: 25, playerName: "Player", color: "#123456", campaigns: [{ campaignId: "one" }, { campaignId: "two" }] },
    { ...sameName, height: "6 ft", age: 34, raceId: "s_elf", bgId: "b_soldier", classes: [{ id: "main", classId: "c_fighter", className: "Fighter", level: 6, subclass: "sc_champion" }] },
  );
  expect(form).toMatchObject({
    ...sameName, heightText: "6 ft", age: "34", raceId: "s_elf", bgId: "b_soldier", classId: "c_fighter", classEntryId: "main", level: 6, subclass: "sc_champion",
    hpMax: "52", ac: "17", speed: "25", characterName: "Hero", playerName: "Player", color: "#123456", campaignIds: ["one", "two"],
  });
  // The two methods that were not used keep the values of an empty form.
  expect([form.standardAssign, form.pbScores]).toEqual([blank.standardAssign, blank.pbScores]);
});

it("ignores stored values of the wrong kind instead of showing them", async () => {
  const { form } = await openEditor({}, { age: { years: 3 }, hair: 5, raceAbilityBonuses: "none", bgAbilityBonuses: 3, chosenClassTools: ["Lute", 7], abilityMethod: "guess" });
  expect(form).toMatchObject({ age: "", hair: "", raceAbilityBonuses: {}, bgAbilityBonuses: {}, chosenClassTools: ["Lute"] });
});

it.each(["standard", "pointbuy"] as const)("reopens %s scores as they were assigned", async (abilityMethod) => {
  const standardAssign = { str: 5, dex: 4, con: 3, int: 2, wis: 1, cha: 0 }, pbScores = { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 };
  const { form, blank } = await openEditor({}, { abilityMethod, standardAssign, pbScores });
  expect(form.abilityMethod).toBe(abilityMethod);
  expect(form.standardAssign).toEqual(abilityMethod === "standard" ? standardAssign : blank.standardAssign);
  expect(form.pbScores).toEqual(abilityMethod === "pointbuy" ? pbScores : blank.pbScores);
});

it("takes background and level-up increases off when the original scores were not stored", async () => {
  const { form } = await openEditor(
    { strScore: 20, dexScore: 14, conScore: 16, intScore: 10, wisScore: 12, chaScore: 9 },
    { abilityMethod: "rolled", bgAbilityBonuses: { str: 2, con: 1 }, classes: [{ id: "main", classId: "c_fighter", level: 8 }],
      chosenLevelUpFeats: [{ classLevel: 4, classEntryId: "main", type: "asi", abilityBonuses: { str: 2 } }, { classLevel: 6, classEntryId: "main", type: "asi", abilityBonuses: { str: 1, wis: 1 } }] },
  );
  expect(form.rolledScores).toEqual({ str: 15, dex: 14, con: 15, int: 10, wis: 11, cha: 9 });
});

it("files a feat's own choices under the class level, which differs from the character level when multiclassing", async () => {
  const { form, summary } = await openEditor({ level: 7 }, {
    classes: [{ id: "main", classId: "c_fighter", level: 4 }, { id: "second", classId: "c_rogue", level: 3 }],
    chosenLevelUpFeats: [{ type: "feat", featId: "f_skilled", classEntryId: "main", classLevel: 4, characterLevel: 7 }],
    chosenFeatOptions: { "levelupfeat:7:f_skilled:skills": ["Stealth"], "levelupfeat:7:f_other:skills": ["Arcana"], "bg:f_tough:x": ["y"] },
  });
  expect(form.chosenFeatOptions).toEqual({ "levelupfeat:4:f_skilled:skills": ["Stealth"], "levelupfeat:7:f_other:skills": ["Arcana"], "bg:f_tough:x": ["y"] });
  expect(summary.preservedLevelUpFeatOptions).toEqual({});
});
