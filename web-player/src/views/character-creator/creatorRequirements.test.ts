import { expect, it } from "vitest";
import { creatorRequirements } from "./creatorRequirements";
import { initForm } from "./utils/CharacterCreatorFormUtils";
import { buildCreatorSubmissionBody } from "./creatorSubmission";
import { requirementBlocks } from "@beholden/shared/domain/progressionRequirements";
import { buildInitialHpProgressionHistory } from "@beholden/shared/domain/progressionHp";
import { buildClassLevelReduction } from "@beholden/shared/domain/progressionReduction";
import { addSheetFeat, featOrigins } from "@beholden/shared/domain/featOrigins";

const cleric = { id: "cleric", name: "Cleric", hd: 8, armor: "", weapons: "", proficiency: "", spellAbility: "wis", preparedSpellChanges: "long_rest", autolevels: [{ level: 1, spellsPrepared: 12, features: [] }] };
function args(): Parameters<typeof creatorRequirements>[0] {
  return {
    form: { ...initForm(null, new URLSearchParams()), ruleset: "5.5e", characterName: "Diego", hpMax: "50", age: "30", gender: "male", classId: "cleric", level: 8, chosenSpells: Array.from({ length: 20 }, (_, i) => `spell-${i}`) },
    classDetail: cleric as never, scores: { wis: 18 }, asiScores: {}, levelUpFeatLevels: [], levelUpFeatConflict: false,
    loads: [], optionsLoaded: true, step5: {} as never, skillsCount: 0, skillOptions: [], invocCount: 0,
    invocationIds: [], spellLists: [], spellChoices: [], spellOptions: {},
  };
}

it("asks only for a ruleset before catalog loading and later choices can begin", () => {
  const base = args();
  expect(creatorRequirements({
    ...base, form: initForm(null, new URLSearchParams()), classDetail: null,
    loads: [{ id: "load:catalog:classes", state: "loading", message: "Loading the classes catalog..." }],
    step5: { ...base.step5, missingCoreLanguages: true },
  })).toEqual([{ id: "ruleset", state: "incomplete", message: "Choose a ruleset.", step: 1 }]);
});

it("requires an explicit class feature alternative instead of allowing the creator to skip both", () => {
  const base = args();
  const original = { id: "enemy", name: "Favored Enemy", optional: true, text: "Rules" }, replacement = { id: "foe", name: "Favored Foe", optional: true, text: "Rules" };
  const classDetail = { ...cleric, choices: [{ id: "enemy-choice", name: "Favored Enemy Feature", options: [{ id: "original", name: "Original", features: ["enemy"] }, { id: "replacement", name: "Replacement", features: ["foe"] }] }], autolevels: [{ level: 1, features: [original, replacement] }] };
  const required = creatorRequirements({ ...base, classDetail: classDetail as never });
  expect(required.find((entry) => entry.id === "class-option:Favored Enemy Feature")?.state).toBe("incomplete");
  const selected = creatorRequirements({ ...base, classDetail: classDetail as never, form: { ...base.form, chosenOptionals: ["Favored Foe"] } });
  expect(selected.find((entry) => entry.id === "class-option:Favored Enemy Feature")?.state).toBe("complete");
});

it("creator accepts the same flexible spell model as level-up without skipping required feat spells", () => {
  expect(creatorRequirements(args()).filter(requirementBlocks)).toEqual([]);
  const required = creatorRequirements({ ...args(), spellChoices: [{ key: "feat:spell", title: "Feat spell", count: 1 }], spellOptions: {} });
  expect(required.find((entry) => entry.id === "feat:spell")?.state).toBe("loading");
  const loaded = creatorRequirements({ ...args(), spellChoices: [{ key: "feat:spell", count: 1 }], spellOptions: { "feat:spell": [{ id: "misty-step" }] } });
  expect(loaded.find((entry) => entry.id === "feat:spell")?.state).toBe("incomplete");
});

it("creator final requirements include duplicate feats and malformed ASIs even after a step jump", () => {
  const base = args();
  const requirements = creatorRequirements({ ...base, levelUpFeatLevels: [8], levelUpFeatConflict: true,
    form: { ...base.form, chosenLevelUpFeats: [{ level: 8, type: "asi", abilityBonuses: { str: -1, con: 3 } }] } });
  expect(requirements.filter(requirementBlocks).map((entry) => entry.id)).toEqual(["level-8-choice", "duplicate-feats"]);
});

it("creator includes untouched secondary classes in the level cap", () => {
  const base = args();
  const requirements = creatorRequirements({ ...base, form: { ...base.form, level: 19 },
    existingClasses: [{ classId: "cleric", level: 8 }, { classId: "wizard", level: 2 }] });
  expect(requirements.filter(requirementBlocks).map((entry) => entry.id)).toContain("character-level");
});

// Preparation is a flag on each spell's entry (shared/domain/spellPreparation).
const preparedNames = (spells: Array<{ name: string; prepared?: boolean }> | undefined) =>
  (spells ?? []).filter((spell) => spell.prepared).map((spell) => spell.name).sort();

it("creator edits preserve actual preparations instead of preparing every stored spell", async () => {
  const form = { ...args().form, chosenSpells: ["bless-id", "aid-id"] };
  const { body } = await buildCreatorSubmissionBody({
    form, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [{ id: "bless-id", name: "Bless", level: 1 }, { id: "aid-id", name: "Aid", level: 2 }] as never,
    classInvocations: [], isEditing: true,
    existingSpells: [{ id: "bless-id", name: "Bless", prepared: true }, { id: "aid-id", name: "Aid" }],
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(preparedNames(body.characterData.proficiencies?.spells as never)).toEqual(["Bless"]);
  expect(body.characterData).not.toHaveProperty("preparedSpells");
  expect(Object.values(body.characterData.classSpellSelections)[0]?.chosenSpells).toEqual(form.chosenSpells);
  expect(body.characterData).not.toHaveProperty("chosenSpells");
});


it("creator saves scoped spell choices without replacing another class or imported identity", async () => {
  const form = { ...args().form, chosenCantrips: ["cleric-cantrip"], chosenSpells: ["cleric-spell"] };
  const secondary = { chosenSpells: ["wizard-spell"], chosenCantrips: ["wizard-cantrip"] };
  const shield = { name: "Shield", source: "Wizard", classEntryId: "wizard-entry", sourceKey: "class:wizard-entry", prepared: true };
  const { body } = await buildCreatorSubmissionBody({
    form, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
    existingClasses: [{ id: "imported-cleric", classId: "cleric", level: 8 }, { id: "wizard-entry", classId: "wizard", level: 2 }],
    existingSpells: [shield],
    existingProficiencies: { spells: [shield] } as never,
    existingClassSpellSelections: { "imported-cleric": { chosenSpells: ["old-choice"] }, "wizard-entry": secondary },
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.progressionClassEntryId).toBe("imported-cleric");
  expect(body.characterData.classes.map((entry) => entry.id)).toEqual(["imported-cleric", "wizard-entry"]);
  expect(body.characterData.classSpellSelections["wizard-entry"]).toEqual({ ...secondary, chosenInvocations: [] });
  expect(body.characterData.classSpellSelections["imported-cleric"]).toMatchObject({ chosenSpells: ["cleric-spell"], chosenCantrips: ["cleric-cantrip"] });
  // The other class's prepared spell survives the primary class being rebuilt.
  expect(preparedNames(body.characterData.proficiencies?.spells as never)).toEqual(["Shield"]);
  const { readClassSpellSelection } = await import("@/domain/character/classSpellSelections");
  const reloaded = JSON.parse(JSON.stringify(body.characterData));
  expect(readClassSpellSelection(reloaded, "imported-cleric").chosenSpells).toEqual(form.chosenSpells);
  expect(readClassSpellSelection(reloaded, "wizard-entry").chosenSpells).toEqual(secondary.chosenSpells);
});

it("new characters persist an initial reversible HP baseline", async () => {
  const form = { ...args().form, level: 1, hpMax: "8", abilityMethod: "pointbuy" as const, pbScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
  const { body } = await buildCreatorSubmissionBody({
    form, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: false,
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.characterData.hpProgressionHistory).toEqual([
    expect.objectContaining({ characterLevelBefore: 0, characterLevelAfter: 1, classLevelAfter: 1, levelHpGain: 8, hpMethod: "average" }),
  ]);
});

it("creator stamps primary ASIs and preserves secondary class feat records", async () => {
  const form = { ...args().form, chosenLevelUpFeats: [{ level: 8, type: "asi" as const, abilityBonuses: { wis: 2 } }] };
  const secondaryFeat = { level: 4, classEntryId: "wizard-entry", classLevel: 4, characterLevel: 12, type: "feat" as const, featId: "observant", abilityBonuses: { int: 1 } };
  const { body } = await buildCreatorSubmissionBody({
    form, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
    existingClasses: [{ id: "cleric-entry", classId: "cleric", level: 8 }, { id: "wizard-entry", classId: "wizard", level: 4 }],
    preservedLevelUpFeats: [secondaryFeat],
    preservedLevelUpFeatOptions: { "levelupfeat:12:observant:skill": ["Investigation"] },
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.characterData.chosenLevelUpFeats).toEqual([
    secondaryFeat,
    expect.objectContaining({ level: 8, classEntryId: "cleric-entry", classLevel: 8, sourceFeatureId: "class:cleric-entry:asi:8", type: "asi" }),
  ]);
  expect(body.intScore).toBe(9);
  expect(body.characterData.chosenFeatOptions["levelupfeat:12:observant:skill"]).toEqual(["Investigation"]);
});

it("keeps an explicitly sheet-added feat independent of a class through creator edits", async () => {
  const manual = addSheetFeat({}, "sheet-alert", [], 7);
  const edited = await submittedBody({ existingExtraFeatIds: ["sheet-alert"], existingProgressionSelectionOccurrences: manual.progressionSelectionOccurrences });
  expect(featOrigins(edited.characterData, "sheet-alert")).toEqual([expect.objectContaining({ source: "sheet", classEntryId: null, classLevel: null, characterLevel: 7 })]);
});

it("creator edits carry the revision they hydrated", async () => {
  const { body } = await buildCreatorSubmissionBody({
    form: args().form, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true, existingCharacterRevision: 9876,
    existingClasses: [{ id: "cleric-entry", classId: "cleric", level: 8 }], existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.expectedCharacterRevision).toBe(9876);
});

it("an edit leaves the current hit points alone, since another class's Tough may have raised the maximum", async () => {
  const { body } = await buildCreatorSubmissionBody({
    form: { ...args().form, level: 8, hpMax: "43" }, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
    existingHpMax: 43, existingHpCurrent: 61,
    existingClasses: [{ id: "cleric-entry", classId: "cleric", level: 8 }, { id: "fighter-entry", classId: "fighter", level: 1 }],
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.hpCurrent).toBe(61);
  // The sheet works out the real maximum and stops the hit points there.
  expect(body.characterData).not.toHaveProperty("derivedHpMax");
});

it("an exact single-class level-down reverses HP history and preserves existing damage", async () => {
  const history = buildInitialHpProgressionHistory({ level: 8, hitDie: 8, constitution: 8, hpMax: 35, classEntryId: "cleric-entry" });
  const { body } = await buildCreatorSubmissionBody({
    form: { ...args().form, level: 7, hpMax: "35" }, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
    existingHpMax: 35, existingHpCurrent: 30, existingHpProgressionHistory: history,
    existingClasses: [{ id: "cleric-entry", classId: "cleric", level: 8 }],
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.hpMax).toBe(31);
  expect(body.hpCurrent).toBe(26);
  expect(body.characterData.hpProgressionHistory?.at(-1)?.characterLevelAfter).toBe(7);
});

it("a reviewed legacy level-down replaces ambiguous HP history with the entered aggregate baseline", async () => {
  const legacyAggregate = buildInitialHpProgressionHistory({ level: 8, hitDie: 8, constitution: 8, hpMax: 40, classEntryId: "cleric-entry", hpMethod: "manual" });
  const { body } = await buildCreatorSubmissionBody({
    form: { ...args().form, level: 7, hpMax: "34" }, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
    existingHpMax: 40, existingHpCurrent: 35, existingHpProgressionHistory: legacyAggregate,
    existingClasses: [{ id: "cleric-entry", classId: "cleric", level: 8 }],
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
  });
  expect(body.hpMax).toBe(34);
  expect(body.hpCurrent).toBe(29);
  expect(body.characterData.hpProgressionHistory).toEqual([
    expect.objectContaining({ characterLevelBefore: 0, characterLevelAfter: 7, baseHpMaxAfter: 34, hpMethod: "manual" }),
  ]);
});

async function submittedBody(overrides: Record<string, unknown>) {
  const { body } = await buildCreatorSubmissionBody({
    form: args().form, classDetail: cleric as never, selectedClassSummary: null, raceDetail: null, bgDetail: null,
    featDetailCache: {}, resolvedRaceFeatDetail: null, resolvedBgOriginFeatDetail: null,
    classFeatDetails: {}, levelUpFeatDetails: [], featSpellChoiceOptions: {}, growthOptionEntriesByKey: {},
    classCantrips: [], classSpells: [], classInvocations: [], isEditing: true,
    existingExtraFeatIds: [], existingInvocationFeatIds: [],
    classifyFeatSelection: () => null, api: async () => { throw new Error("Unexpected lookup"); },
    ...overrides,
  } as Parameters<typeof buildCreatorSubmissionBody>[0]);
  return body;
}
async function submitted(overrides: Record<string, unknown>) { return (await submittedBody(overrides)).characterData as Record<string, unknown>; }

it("saves background picks, so editing the character later can't lose them", async () => {
  const picks = { chosenBgSkills: ["Insight"], chosenBgTools: ["Drum"], chosenBgLanguages: ["Giant"] };
  expect(await submitted({ form: { ...args().form, ...picks } })).toMatchObject(picks);
});

it("doesn't give a class ownership of a sheet feat, so reducing a level keeps it", async () => {
  const data = await submitted({ existingExtraFeatIds: ["f_alert"], existingClasses: [{ id: "entry", classId: "cleric", level: 8 }] });
  expect(data.extraFeatIds).toEqual(["f_alert"]);
  expect((data.progressionSelectionOccurrences as Array<{ kind: string; classEntryId?: string }>).filter((entry) => entry.kind === "extra-feat" && entry.classEntryId)).toEqual([]);
});

it("blocks saving on a step problem and links it to its step", () => {
  const requirement = creatorRequirements({ ...args(), stepProblems: [{ id: "species-size", message: "Choose your species size.", step: 3 }] })
    .find((entry) => entry.id === "species-size")!;
  expect(requirementBlocks(requirement)).toBe(true);
  expect(requirement.step).toBe(3);
});

it("creates a level-19 Epic Boon, reloads its saved payload and reverses it without losing a sheet feat", async () => {
  const boon = { id: "boon", name: "Epic Boon", parsed: { category: "Epic Boon", grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [{ id: "ability", type: "ability_score", count: 1, options: ["Strength"], amount: 1, maximum: 30 }] } };
  const form = { ...args().form, level: 19, hpMax: "98", abilityMethod: "rolled", rolledScores: { str: 20, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, chosenLevelUpFeats: [{ level: 19, type: "feat", featId: "boon", abilityBonuses: {} }], chosenFeatOptions: { "levelupfeat:19:boon:ability": ["Strength"] } };
  const created = await submittedBody({ form, isEditing: false, featDetailCache: { boon }, levelUpFeatDetails: [{ level: 19, featId: "boon", feat: boon }], existingExtraFeatIds: ["sheet-feat"] });
  const saved = JSON.parse(JSON.stringify(created));
  expect(saved.strScore).toBe(21);
  expect(saved.characterData.chosenLevelUpFeats).toContainEqual(expect.objectContaining({ featId: "boon", classLevel: 19 }));
  const reduced = buildClassLevelReduction({ classEntryId: "class_cleric", classes: saved.characterData.classes, characterData: saved.characterData, level: 19, hpMax: saved.hpMax, hpCurrent: saved.hpCurrent, abilityScores: { str: saved.strScore } });
  if ("error" in reduced) throw new Error(reduced.error);
  expect(reduced.level).toBe(18);
  expect(reduced.hpMax).toBe(93);
  expect(reduced.abilityScores.str).toBe(20);
  expect(reduced.characterData.chosenLevelUpFeats).toEqual([]);
  expect(reduced.characterData.extraFeatIds).toContain("sheet-feat");
});

it("keeps an unowned sheet feat through a creator edit followed by level reduction", async () => {
  const history = buildInitialHpProgressionHistory({ level: 8, hitDie: 8, constitution: 10, hpMax: 43, classEntryId: "entry" });
  const form = { ...args().form, hpMax: "43", abilityMethod: "rolled", rolledScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
  const edited = await submittedBody({ form, existingExtraFeatIds: ["sheet-feat"], existingClasses: [{ id: "entry", classId: "cleric", level: 8 }], existingHpProgressionHistory: history, existingHpMax: 43, existingHpCurrent: 43 });
  const saved = JSON.parse(JSON.stringify(edited));
  const reduced = buildClassLevelReduction({ classEntryId: "entry", classes: saved.characterData.classes, characterData: { hpProgressionHistory: history, ...saved.characterData }, level: 8, hpMax: saved.hpMax, hpCurrent: saved.hpCurrent });
  if ("error" in reduced) throw new Error(reduced.error);
  expect(reduced.characterData.extraFeatIds).toContain("sheet-feat");
});

it("reverses a creator's level-19 Constitution boon including its retroactive HP", async () => {
  const boon = { id: "boon", name: "Epic Boon", parsed: { category: "Epic Boon", grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [{ id: "ability", type: "ability_score", count: 1, options: ["Constitution"], amount: 1, maximum: 30 }] } };
  const form = { ...args().form, level: 19, hpMax: "155", abilityMethod: "rolled", rolledScores: { str: 10, dex: 10, con: 15, int: 10, wis: 10, cha: 10 }, chosenLevelUpFeats: [{ level: 19, type: "feat", featId: "boon", abilityBonuses: {} }], chosenFeatOptions: { "levelupfeat:19:boon:ability": ["Constitution"] } };
  const saved = JSON.parse(JSON.stringify(await submittedBody({ form, isEditing: false, levelUpFeatDetails: [{ level: 19, featId: "boon", feat: boon }] })));
  expect(saved.conScore).toBe(16);
  const reduced = buildClassLevelReduction({ classEntryId: "class_cleric", classes: saved.characterData.classes, characterData: saved.characterData, level: 19, hpMax: saved.hpMax, hpCurrent: saved.hpCurrent, abilityScores: { con: saved.conScore } });
  if ("error" in reduced) throw new Error(reduced.error);
  expect(reduced.abilityScores.con).toBe(15);
  expect(reduced.hpMax).toBe(129);
  expect(reduced.hpCurrent).toBe(129);
});

it("applies ordinary feat caps before a later boon, storing only actual increases", async () => {
  const parsed = { grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: {} }, choices: [{ id: "ability", type: "ability_score", count: 1, options: ["Strength"], amount: 2, maximum: 20 }] };
  const ordinary = { id: "ordinary", name: "Ordinary", parsed };
  const boon = { id: "boon", name: "Epic Boon", parsed: { ...parsed, choices: [{ ...parsed.choices[0], amount: 1, maximum: 30 }] } };
  const form = { ...args().form, level: 19, hpMax: "98", abilityMethod: "rolled", rolledScores: { str: 19, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, chosenLevelUpFeats: [{ level: 4, type: "feat", featId: "ordinary", abilityBonuses: {} }, { level: 19, type: "feat", featId: "boon", abilityBonuses: {} }], chosenFeatOptions: { "levelupfeat:4:ordinary:ability": ["Strength"], "levelupfeat:19:boon:ability": ["Strength"] } };
  const saved = JSON.parse(JSON.stringify(await submittedBody({ form, isEditing: false, levelUpFeatDetails: [{ level: 4, featId: "ordinary", feat: ordinary }, { level: 19, featId: "boon", feat: boon }] })));
  expect(saved.strScore).toBe(21);
  expect(saved.characterData.chosenLevelUpFeats.map((entry: { abilityBonuses: unknown }) => entry.abilityBonuses)).toEqual([{ str: 1 }, { str: 1 }]);
});

it("creates a fixed-increase Epic Boon above 20 without requiring an ability choice", async () => {
  const boon = { id: "boon", name: "Boon of Irresistible Offense (Strength)", parsed: { category: "E", grants: { skills: [], tools: [], languages: [], armor: [], weapons: [], savingThrows: [], spells: [], cantrips: [], abilityIncreases: { strength: 1 } }, choices: [] } };
  const form = { ...args().form, level: 19, hpMax: "98", abilityMethod: "rolled", rolledScores: { str: 20, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, chosenLevelUpFeats: [{ level: 19, type: "feat", featId: "boon", abilityBonuses: {} }] };
  const saved = await submittedBody({ form, isEditing: false, levelUpFeatDetails: [{ level: 19, featId: "boon", feat: boon }] });
  expect(saved.strScore).toBe(21);
  expect(saved.characterData.chosenLevelUpFeats).toContainEqual(expect.objectContaining({ abilityBonuses: { str: 1 } }));
});

it("blocks creator and editor submission until every repeated Lessons grant and its nested choices are complete", () => {
  const base = args(), key = "invocation:lesson";
  const requirements = (count: number, selected: string[], nested = true) => creatorRequirements({ ...base, form: { ...base.form, chosenFeatOptions: { [key]: selected } }, invocationFeatChoices: [{ key, count, options: [{ id: "alert" }, { id: "tough" }] }], invocationGrantedFeatChoicesValid: nested });
  for (const [count, selected, nested] of [[1, [], true], [2, ["alert"], true], [1, ["missing"], true], [1, ["alert"], false]] as Array<[number,string[],boolean]>)
    expect(requirements(count, selected, nested).find((entry) => entry.id === "invocation-feat-options")?.state).toBe("incomplete");
  expect(requirements(2, ["alert", "tough"]).find((entry) => entry.id === "invocation-feat-options")?.state).toBe("complete");
});
