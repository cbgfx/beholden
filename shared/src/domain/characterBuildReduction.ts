import { applyCharacterBuildCommand, characterBuildProblem, projectCharacterBuild, type CharacterBuild } from "./characterBuild";
import { removeHpProgressionClassLevel } from "./progressionHp";

export function reduceCharacterBuildLevel(args: {
  classEntryId: string; characterData: Record<string, any>; level: number; hpMax: number; hpCurrent: number;
  abilityScores?: Record<string, number | null | undefined>;
}) {
  const build = args.characterData.characterBuild as CharacterBuild;
  const problem = characterBuildProblem(build);
  if (problem) return { error: problem };
  if (build.records.some((record) => record.kind === "hp-effect" && (record.value as any).flat == null))
    return { error: "Save this character in the editor or rebuild it before reducing levels: its older HP bonus records do not distinguish flat and per-level bonuses." };
  const owner = build.classes.find((entry) => entry.id === args.classEntryId);
  if (!owner) return { error: "The selected class no longer exists." };
  let next: CharacterBuild;
  try { next = applyCharacterBuildCommand(build, { type: "reduce-class", classEntryId: owner.id }); }
  catch (error) { return { error: (error as Error).message }; }
  const retained = new Set(next.records.map((entry) => entry.id));
  const removedAdvancements = build.records.filter((entry) => entry.kind === "advancement" && !retained.has(entry.id));
  const constitutionDecrease = removedAdvancements.reduce((sum, entry) => sum + Math.max(0, Number((entry.value as any).abilityBonuses?.con) || 0), 0);
  const hp = removeHpProgressionClassLevel(build.hpHistory, owner.id, owner.level, constitutionDecrease);
  if (!hp) return { error: "This class level cannot be removed safely because its exact per-level HP record is missing." };
  next = { ...next, hpHistory: hp.history };
  const abilityScores = { ...args.abilityScores } as Record<string, number>;
  for (const entry of removedAdvancements) for (const [ability, bonus] of Object.entries((entry.value as any).abilityBonuses ?? {}))
    abilityScores[ability] = Math.max(1, Number(abilityScores[ability] ?? 10) - Math.max(0, Number(bonus) || 0));
  const effectBefore = build.records.filter((entry) => entry.kind === "hp-effect").reduce((sum, entry) => sum + Math.max(0, Number((entry.value as any).flat) || 0) + Math.max(0, Number((entry.value as any).multiplier) || 0) * args.level, 0);
  const effectAfter = next.records.filter((entry) => entry.kind === "hp-effect").reduce((sum, entry) => sum + Math.max(0, Number((entry.value as any).flat) || 0) + Math.max(0, Number((entry.value as any).multiplier) || 0) * (args.level - 1), 0);
  const featureLoss = Math.max(0, effectBefore - effectAfter);
  return { level: args.level - 1, hpMax: hp.hpMax,
    hpCurrent: Math.max(0, Math.min(hp.hpMax + effectAfter, args.hpCurrent - Math.max(0, args.hpMax - hp.hpMax) - featureLoss)),
    ...(build.classes[0]?.id === owner.id && owner.level === 1 ? { className: next.classes[0]?.className ?? "Class" } : {}),
    abilityScores, characterData: projectCharacterBuild({ ...args.characterData, characterBuild: next }) };
}
