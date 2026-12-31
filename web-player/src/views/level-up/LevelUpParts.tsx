import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { C } from "@/lib/theme";
import { SectionTitle } from "@/ui/SectionTitle";
import { abilityMod, formatModifier } from "@/views/character/CharacterSheetUtils";
import { isClassExpertiseKey, normalizeChoiceKey } from "@/views/character-creator/utils/CharacterCreatorUtils";
import { ABILITY_KEYS, ABILITY_LABELS } from "@/views/character-creator/constants/CharacterCreatorConstants";
import type { HpChoice } from "@/views/level-up/LevelUpTypes";

export { FeatSelectionSection } from "./LevelUpFeatSelectionSection";

export interface LevelUpExpertiseChoice {
  key: string;
  source: string;
  count: number;
  options: string[] | null;
}

/** Renders a typed `selection_replacement` choice for a class-level exclusive option group
 * (Fighting Style, Pact Boon): shows the currently-held option and lets the player switch to a
 * different one from the same group. Optional — leaving it untouched keeps the current pick. */
export function ExclusiveChoiceReplacementSection(props: {
  accentColor: string;
  title: string;
  choice: { key: string; currentOptionId: string | null; options: Array<{ id: string; name: string }> };
  chosenFeatureChoices: Record<string, string[]>;
  onSelect: (choiceKey: string, optionId: string) => void;
}) {
  const { accentColor, title, choice, chosenFeatureChoices, onSelect } = props;
  const pending = chosenFeatureChoices[choice.key]?.[0] ?? choice.currentOptionId;

  return (
    <div>
      <div style={{ fontSize: "var(--fs-body)", fontWeight: 800, color: C.text, marginBottom: 8 }}>{title}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {choice.options.map((option) => (
          <ChoiceBtn
            key={option.id}
            active={pending === option.id}
            onClick={() => onSelect(choice.key, option.id)}
            accent={accentColor}
          >
            {option.name}
          </ChoiceBtn>
        ))}
      </div>
    </div>
  );
}

export function Wrap({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ height: "100%", overflowY: "auto", background: C.bg, color: C.text }}>
      <div style={{
        width: "min(75vw, 1100px)", maxWidth: "1100px", margin: "0 auto", padding: "24px 16px 140px",
        fontFamily: "system-ui, Segoe UI, Arial", color: C.text,
      }}>
        {children}
      </div>
    </div>
  );
}

export function BackBtn({ onClick }: { onClick: () => void }) {
  const translateUi = useUiTranslation("playerUi");
  return (
    <button onClick={onClick} style={{
      background: "none", border: "none", cursor: "pointer", color: C.muted,
      fontSize: "var(--fs-subtitle)", padding: "6px 0",
    }}>{translateUi("← Back")}</button>
  );
}

export function Section({ title, accent, children }: { title: string; accent: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 10, padding: "9px 12px 12px", borderRadius: "var(--radius-panel)", background: C.panelBg }}>
      <SectionTitle color={accent}>{title}</SectionTitle>
      {children}
    </div>
  );
}

export function ChoiceBtn({ active, onClick, accent, children }: {
  active: boolean;
  onClick: () => void;
  accent?: string;
  children: React.ReactNode;
}) {
  const color = accent ?? C.accentHl;
  return (
    <button
      onClick={onClick}
      style={{
        flex: "0 1 auto", padding: "10px 14px", borderRadius: "var(--radius-ctrl)", cursor: "pointer",
        border: `1px solid ${active ? color : C.panelBorder}`,
        background: active ? `${color}18` : "transparent",
        color: active ? C.text : C.muted,
        fontSize: "var(--fs-subtitle)", fontWeight: active ? 700 : 500,
        transition: "border-color 0.15s, background 0.15s",
      }}
    >
      {children}
    </button>
  );
}

export function LevelUpHpSection(props: {
  nextLevel: number;
  hd: number;
  conMod: number;
  hpChoice: HpChoice;
  hpAverage: number;
  physicalDieResult: number | null;
  manualHp: string;
  hpGain: number | null;
  featHpBonus: number;
  constitutionHpAdjustment?: number;
  hpMax: number;
  accentColor: string;
  onChooseAverage: () => void;
  onChooseRoll: () => void;
  onChooseManual: () => void;
  onManualChange: (value: string) => void;
  onPhysicalDieChange: (value: string) => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const constitutionHpAdjustment = props.constitutionHpAdjustment ?? 0;
  const { nextLevel, hd, conMod, hpChoice, hpAverage, physicalDieResult, manualHp, hpGain, featHpBonus, hpMax, accentColor, onChooseAverage, onChooseRoll, onChooseManual, onManualChange, onPhysicalDieChange } = props;
  return (
    <Section title={translateUi("HP at Level {{value1}}", { value1: nextLevel })} accent={accentColor}>
      <div style={{ fontSize: "var(--fs-small)", color: C.muted, marginBottom: 10 }}>
        {translateUi("Hit Die: d")}{hd} {translateUi("· CON modifier:")} {formatModifier(conMod)}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <ChoiceBtn active={hpChoice === "average"} onClick={onChooseAverage}>
          {translateUi("Take average —")} <strong>+{hpAverage}</strong>
        </ChoiceBtn>
        <ChoiceBtn active={hpChoice === "roll"} onClick={onChooseRoll} accent={C.green}>
          {hpChoice === "roll" && physicalDieResult !== null
            ? <>{translateUi("🎲 Rolled —")} <strong>{physicalDieResult}</strong> <span style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{translateUi("(+{{value1}} HP; click to re-roll)", { value1: Math.max(1, physicalDieResult + conMod) })}</span></>
            : <>{translateUi("🎲 Roll 1d")}{hd}</>}
        </ChoiceBtn>
        <ChoiceBtn active={hpChoice === "manual"} onClick={onChooseManual} accent="#f59e0b">
          {translateUi("Manual HP")}
        </ChoiceBtn>
      </div>
      {hpChoice === "manual" && (
        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            value={manualHp}
            onChange={(e) => onManualChange(e.target.value)}
            placeholder={translateUi("Enter total gained (e.g. {{value1}}-{{value2}})", { value1: Math.max(1, 1 + conMod), value2: Math.max(1, hd + conMod) })}
            style={{
              flex: "0 1 280px", padding: "10px 12px", borderRadius: "var(--radius-ctrl)",
              border: `1px solid ${C.panelBorder}`, background: "rgba(255,255,255,0.04)",
              color: C.text, fontSize: "var(--fs-medium)", fontWeight: 700, outline: "none",
            }}
          />
          <input
            type="number"
            min={1}
            max={hd}
            inputMode="numeric"
            value={physicalDieResult ?? ""}
            onChange={(event) => onPhysicalDieChange(event.target.value)}
            placeholder={`Optional physical d${hd} result`}
            aria-label={`Physical d${hd} result`}
            style={{ flex: "0 1 230px", padding: "10px 12px", borderRadius: "var(--radius-ctrl)", border: `1px solid ${C.panelBorder}`, background: "rgba(255,255,255,0.04)", color: C.text, fontSize: "var(--fs-medium)", fontWeight: 700, outline: "none" }}
          />
          <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>
            {physicalDieResult == null
              ? translateUi("Enter this level's HP gain using the CON modifier shown above. You can also record the raw physical die result.")
              : `Physical ${physicalDieResult} ${formatModifier(conMod)} CON = ${Math.max(1, physicalDieResult + conMod)} HP. Constitution increases from this level-up are added separately.`}
          </div>
        </div>
      )}
      {constitutionHpAdjustment !== 0 && <p style={{ color: C.muted }}>Constitution increase: +{constitutionHpAdjustment} HP across {nextLevel} levels.</p>}
      {hpGain !== null && (
        <div style={{ marginTop: 10, fontSize: "var(--fs-subtitle)", color: C.muted }}>
          {translateUi("New HP max:")} <span style={{ color: C.text, fontWeight: 700 }}>{hpMax} + {hpGain}{constitutionHpAdjustment > 0 ? ` + ${constitutionHpAdjustment}` : ""}{featHpBonus > 0 ? ` + ${featHpBonus}` : ""} = {hpMax + hpGain + constitutionHpAdjustment + featHpBonus}</span>
        </div>
      )}
    </Section>
  );
}

export function AsiAbilityGrid(props: {
  baseScores: Record<string, number>;
  asiStats: Record<string, number>;
  accentColor: string;
  onToggle: (key: string) => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const { baseScores, asiStats, accentColor, onToggle } = props;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
      {ABILITY_KEYS.map((k) => {
        const base = baseScores[k] ?? 10;
        const delta = asiStats[k] ?? 0;
        const preview = Math.min(20, base + delta);
        const maxed = base >= 20;
        const selected = delta > 0;
        return (
          <button
            key={k}
            onClick={() => !maxed && onToggle(k)}
            style={{
              padding: "10px 6px", borderRadius: "var(--radius-ctrl)", cursor: maxed ? "default" : "pointer",
              border: `1px solid ${selected ? accentColor : C.panelBorder}`,
              background: selected ? `${accentColor}18` : "transparent",
              color: maxed ? C.muted : C.text, textAlign: "center",
            }}
          >
            <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginBottom: 2 }}>{ABILITY_LABELS[k]}</div>
            <div style={{ fontSize: "var(--fs-large)", fontWeight: 900 }}>
              {preview}
              {selected && <span style={{ fontSize: "var(--fs-small)", color: accentColor }}> +{delta}</span>}
            </div>
            <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{formatModifier(abilityMod(preview))}</div>
            {maxed && <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{translateUi("MAX")}</div>}
          </button>
        );
      })}
    </div>
  );
}

export function ExpertiseSelectionSection(props: {
  accentColor: string;
  expertiseChoices: LevelUpExpertiseChoice[];
  chosenExpertise: Record<string, string[]>;
  proficientSkills: string[];
  existingExpertise: string[];
  onToggleExpertise: (choiceKey: string, skill: string, count: number) => void;
}) {
  const { accentColor, expertiseChoices, chosenExpertise, proficientSkills, existingExpertise, onToggleExpertise } = props;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {expertiseChoices.map((choice) => {
        const selected = chosenExpertise[choice.key] ?? [];
        const proficientSkillKeys = new Set(proficientSkills.map((skill) => normalizeChoiceKey(skill)));
        const existingExpertiseKeys = new Set(existingExpertise.map((skill) => normalizeChoiceKey(skill)));
        const options = (choice.options ?? proficientSkills)
          .filter((skill) => proficientSkillKeys.has(normalizeChoiceKey(skill)))
          .filter((skill) => !existingExpertiseKeys.has(normalizeChoiceKey(skill)) || selected.some((entry) => normalizeChoiceKey(entry) === normalizeChoiceKey(skill)));
        return (
          <div key={choice.key}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
              <div style={{ fontSize: "var(--fs-body)", fontWeight: 800, color: C.text }}>{choice.source}</div>
              <div style={{ fontSize: "var(--fs-small)", color: selected.length >= choice.count ? accentColor : C.muted }}>
                {selected.length} / {choice.count}
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {options.map((skill) => {
                const isSelected = selected.some((entry) => normalizeChoiceKey(entry) === normalizeChoiceKey(skill));
                const blocked = !isSelected && (selected.length >= choice.count || existingExpertiseKeys.has(normalizeChoiceKey(skill)));
                return (
                  <ChoiceBtn
                    key={skill}
                    active={isSelected}
                    onClick={() => {
                      if (blocked) return;
                      onToggleExpertise(choice.key, skill, choice.count);
                    }}
                    accent={accentColor}
                  >
                    {skill}
                  </ChoiceBtn>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Renders a typed `{kind:"expertise", replace:true}` choice (e.g. Bardic Versatility): pick which
 * currently-held Expertise skill to give up, then pick its replacement. Net Expertise count never
 * changes — this is a swap, not an additional pick. */
export function ExpertiseReplacementSection(props: {
  accentColor: string;
  replacementChoices: LevelUpExpertiseChoice[];
  chosenExpertise: Record<string, string[]>;
  proficientSkills: string[];
  existingExpertise: string[];
  onToggleExpertise: (choiceKey: string, skill: string, count: number) => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const { accentColor, replacementChoices, chosenExpertise, proficientSkills, existingExpertise, onToggleExpertise } = props;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {replacementChoices.map((choice) => {
        const targetKey = `${choice.key}:target`;
        const target = chosenExpertise[targetKey]?.[0] ?? null;
        const selected = chosenExpertise[choice.key] ?? [];
        const proficientSkillKeys = new Set(proficientSkills.map((skill) => normalizeChoiceKey(skill)));
        // Only the skills chosen for the class's own Expertise can be traded, not one from a feat.
        const replaceable = existingExpertise.filter((skill) => Object.entries(chosenExpertise).some(([key, names]) =>
          isClassExpertiseKey(key) && !replacementChoices.some((entry) => key === entry.key || key === `${entry.key}:target`)
          && names.some((name) => normalizeChoiceKey(name) === normalizeChoiceKey(skill))));
        const existingExpertiseKeys = new Set(existingExpertise.map((skill) => normalizeChoiceKey(skill)));
        const newSkillOptions = (choice.options ?? proficientSkills)
          .filter((skill) => proficientSkillKeys.has(normalizeChoiceKey(skill)))
          .filter((skill) =>
            !existingExpertiseKeys.has(normalizeChoiceKey(skill))
            || normalizeChoiceKey(skill) === (target ? normalizeChoiceKey(target) : "")
            || selected.some((entry) => normalizeChoiceKey(entry) === normalizeChoiceKey(skill))
          );
        return (
          <div key={choice.key}>
            <div style={{ fontSize: "var(--fs-body)", fontWeight: 800, color: C.text, marginBottom: 8 }}>{choice.source}</div>
            <div style={{ fontSize: "var(--fs-small)", color: C.muted, marginBottom: 6 }}>{translateUi("Replace this Expertise:")}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              {replaceable.map((skill) => (
                <ChoiceBtn
                  key={skill}
                  active={target !== null && normalizeChoiceKey(target) === normalizeChoiceKey(skill)}
                  onClick={() => {
                    // Single-select: switching directly to a different skill requires clearing the
                    // old pick first — toggleMultiChoice alone would no-op since count is already met.
                    if (target && normalizeChoiceKey(target) !== normalizeChoiceKey(skill)) onToggleExpertise(targetKey, target, 1);
                    onToggleExpertise(targetKey, skill, 1);
                  }}
                  accent={accentColor}
                >
                  {skill}
                </ChoiceBtn>
              ))}
            </div>
            {target ? (
              <>
                <div style={{ fontSize: "var(--fs-small)", color: C.muted, marginBottom: 6 }}>{translateUi("Replace with:")}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {newSkillOptions.map((skill) => {
                    const isSelected = selected.some((entry) => normalizeChoiceKey(entry) === normalizeChoiceKey(skill));
                    const currentPick = selected[0] ?? null;
                    return (
                      <ChoiceBtn
                        key={skill}
                        active={isSelected}
                        onClick={() => {
                          if (currentPick && normalizeChoiceKey(currentPick) !== normalizeChoiceKey(skill)) onToggleExpertise(choice.key, currentPick, choice.count);
                          onToggleExpertise(choice.key, skill, choice.count);
                        }}
                        accent={accentColor}
                      >
                        {skill}
                      </ChoiceBtn>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
