import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { ChoiceBtn, Section } from "@/views/level-up/LevelUpParts";
import type { LevelUpCharacter, LevelUpWorkflow } from "./useLevelUpWorkflow";

/** Step 1: which class gains the level, and what a new class asks for. */
export function LevelUpClassStep({ char, model, onReduceLevel }: { char: LevelUpCharacter; model: LevelUpWorkflow; onReduceLevel: () => void }) {
  const translateUi = useUiTranslation("playerUi");
  const accentColor = C.accentHl;
  const {
    classDetail, classEntries, classCatalog, ownedClassDetails, targetClassKey, setTargetClassKey,
    isAddingClass, chosenMulticlassSkills, setChosenMulticlassSkills, chosenMulticlassTools,
    setChosenMulticlassTools, multiclassRequirements, multiclassSkillChoices, multiclassSkillCount, multiclassToolCount,
  } = model;

  return (
    <>
      <Section title={translateUi("Class level")} accent={accentColor}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {classEntries.map((entry) => <ChoiceBtn key={entry.id} active={targetClassKey === entry.id} onClick={() => setTargetClassKey(entry.id)} accent={accentColor}>{entry.className ?? ownedClassDetails[entry.id]?.name ?? "Class"} {entry.level} → {entry.level + 1}</ChoiceBtn>)}
          {classCatalog.filter((option) => !classEntries.some((entry) => entry.classId === option.id)).map((option) => <ChoiceBtn key={option.id} active={targetClassKey === `new:${option.id}`} onClick={() => setTargetClassKey(`new:${option.id}`)} accent={accentColor}>{translateUi("Add")} {option.name}</ChoiceBtn>)}
        </div>
        {char.level > 1 && <div style={{ marginTop: 14 }}><Button variant="ghost" onClick={onReduceLevel}>{translateUi("Reduce a class level")}</Button></div>}
        {isAddingClass && <div style={{ marginTop: 12, display: "grid", gap: 8, fontSize: "var(--fs-small)" }}>
          {multiclassRequirements.map((requirement) => <div key={`${requirement.name}:${requirement.label}`} style={{ color: requirement.met ? C.green : C.red }}>{requirement.met ? "✓" : "✕"} {requirement.name}: {requirement.label}</div>)}
          {multiclassSkillCount > 0 && <div><div style={{ color: C.muted, marginBottom: 6 }}>{translateUi("Choose")} {multiclassSkillCount} {translateUi("skill proficiency")}</div><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{multiclassSkillChoices.map((name) => <ChoiceBtn key={name} active={chosenMulticlassSkills.includes(name)} onClick={() => setChosenMulticlassSkills((current) => current.includes(name) ? current.filter((value) => value !== name) : current.length < multiclassSkillCount ? [...current, name] : current)}>{name}</ChoiceBtn>)}</div></div>}
          {multiclassToolCount > 0 && <div><div style={{ color: C.muted, marginBottom: 6 }}>{translateUi("Choose")} {multiclassToolCount} {translateUi("tool proficiency")}</div><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{Array.from(new Set((classDetail?.multiclass?.tools?.choices ?? []).flatMap((choice) => choice.from))).map((name) => <ChoiceBtn key={name} active={chosenMulticlassTools.includes(name)} onClick={() => setChosenMulticlassTools((current) => current.includes(name) ? current.filter((value) => value !== name) : current.length < multiclassToolCount ? [...current, name] : current)}>{name}</ChoiceBtn>)}</div></div>}
        </div>}
      </Section>
    </>
  );
}
