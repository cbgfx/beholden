// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, deferred } from "@beholden/shared/tests/renderHook";
import { withCharacterBuild } from "@beholden/shared/domain/characterBuildView";
import { projectCharacterBuild } from "@beholden/shared/domain/characterBuild";
import { useLevelUpSubmit } from "./useLevelUpSubmit";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/services/api", async (original) => ({
  ...await original<typeof import("@/services/api")>(), api: mocks.api,
}));

type Args = Parameters<typeof useLevelUpSubmit>[0];
function args(overrides: Partial<Args> = {}): Args {
  const data = withCharacterBuild({ classes: [{ id: "wizard", classId: "c_wizard", className: "Wizard", level: 1 }],
    classSpellSelections: { wizard: { chosenSpells: ["old"] } }, proficiencies: { spells: [{ id: "old", name: "Shield", source: "Wizard", classEntryId: "wizard" }] } }, { classes: [] });
  data.characterBuild.records.find((r: any) => r.kind === "spell")!.acquiredAt = { classLevel: 1, characterLevel: 1 };
  return {
    char: {
      id: "hero", name: "Hero", className: "Wizard", ruleset: "5.5e", level: 1, hpMax: 12, hpCurrent: 7, updatedAt: 123,
      strScore: 10, dexScore: 10, conScore: 12, intScore: 16, wisScore: 10, chaScore: 10,
      characterData: data,
    },
    canConfirm: true, extraFeatSpellSelectionsValid: true, navigate: vi.fn(), setError: vi.fn(),
    nextLevel: 2, nextClassLevel: 2, targetClassEntryId: "wizard", targetClassId: "c_wizard", isAddingClass: false,
    multiclassProficiencies: { skills: [], tools: [], armor: [], weapons: [] },
    hpGain: 5, hpChoice: "manual", physicalDieResult: 4, featHpBonus: 0, subclass: "",
    chosenCantrips: [], chosenSpells: ["old", "new"], chosenInvocations: [], chosenExpertise: {}, chosenFeatOptions: {},
    invocationFeatChoices: [], allInvocationFeatChoices: [], chosenFeatureChoices: {}, expertiseChoices: [], expertiseReplacementChoices: [],
    fightingStyleReplacementChoice: null, pactBoonReplacementChoice: null, featChoiceEntries: [], chosenFeatDetail: null,
    featSourceLabel: "", featSpellChoiceOptions: {}, newFeatures: [], classDetailName: "Wizard",
    classCantrips: [], classSpells: [{ id: "old", name: "Shield", level: 1 }, { id: "new", name: "Magic Missile", level: 1 }], classInvocations: [],
    effectiveChosenCantrips: [], effectiveChosenSpells: ["old", "new"], effectiveChosenInvocations: [],
    classFeatureResolvedSpellChoices: [], classFeatureSpellChoiceOptions: {}, classFeatureProficiencyChoices: [],
    invocationResolvedSpellChoices: [], invocationSpellChoiceOptions: {}, maneuverChoiceEntries: [], planChoiceEntries: [], growthOptionEntriesByKey: {},
    baseScores: { con: 12 }, asiMode: null, asiStats: {}, featAbilityBonuses: {}, ...overrides,
  };
}
beforeEach(() => { mocks.api.mockReset().mockResolvedValue({}); });

it("submits once for simultaneous confirmations and permits retry after failure", async () => {
  const input = args();
  const pending = deferred<unknown>();
  mocks.api.mockReturnValueOnce(pending.promise);
  const hook = await renderHook(() => useLevelUpSubmit(input));
  let first!: Promise<void>;
  await act(async () => { first = hook.result.confirm(); await hook.result.confirm(); });
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(hook.result.saving).toBe(true);
  await act(async () => { pending.reject(new Error("offline")); await first; });
  expect(input.setError).toHaveBeenLastCalledWith("Error: offline");
  expect(input.navigate).not.toHaveBeenCalled();
  expect(hook.result.saving).toBe(false);
  await act(async () => { await hook.result.confirm(); });
  expect(mocks.api).toHaveBeenCalledTimes(2);
  expect(mocks.api.mock.calls[1]).toEqual(mocks.api.mock.calls[0]);
  expect(input.navigate).toHaveBeenCalledWith("/characters/hero");
});

it("sends the real serialized progression payload with HP history and acquisition levels", async () => {
  const hook = await renderHook(() => useLevelUpSubmit(args()));
  await act(async () => { await hook.result.confirm(); });
  expect(mocks.api).toHaveBeenCalledTimes(1);
  const [url, init] = mocks.api.mock.calls[0];
  expect(url).toBe("/api/me/characters/hero");
  expect(init.method).toBe("PUT");
  const payload = JSON.parse(init.body);
  expect(payload.characterData).not.toHaveProperty("classes");
  payload.characterData = projectCharacterBuild(payload.characterData);
  expect(payload).toMatchObject({ expectedCharacterRevision: 123, progressionClassEntryId: "wizard", level: 2, hpMax: 17, hpCurrent: 12 });
  expect(payload.characterData.classes).toEqual([expect.objectContaining({ id: "wizard", level: 2 })]);
  expect(payload.characterData.classSpellSelections.wizard.chosenSpells).toEqual(["old", "new"]);
  expect(payload.characterData.proficiencies.spells).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "old", name: "Shield", level: 1 }),
    expect.objectContaining({ id: "new", name: "Magic Missile", level: 2 }),
  ]));
  expect(payload.characterData.hpProgressionHistory.at(-1)).toMatchObject({ hpMethod: "manual", hitDieResult: 4, levelHpGain: 5, baseHpMaxBefore: 12, baseHpMaxAfter: 17 });
});

it.each([
  { canConfirm: false }, { extraFeatSpellSelectionsValid: false }, { char: null },
])("does not send a progression write when its submission gate is closed: %j", async (gate) => {
  const input = args(gate);
  const hook = await renderHook(() => useLevelUpSubmit(input));
  await act(async () => { await hook.result.confirm(); });
  expect(mocks.api).not.toHaveBeenCalled();
  expect(input.navigate).not.toHaveBeenCalled();
  expect(hook.result.saving).toBe(false);
});

it("leaves the player where they are when a save finishes after they left the page", async () => {
  const input = args();
  const pending = deferred<unknown>();
  mocks.api.mockReturnValueOnce(pending.promise);
  const hook = await renderHook(() => useLevelUpSubmit(input));
  let saving!: Promise<void>;
  await act(async () => { saving = hook.result.confirm(); });
  await hook.unmount();
  pending.resolve({});
  await saving;
  expect(mocks.api).toHaveBeenCalledTimes(1);
  expect(input.navigate).not.toHaveBeenCalled();
});
