import { selectableFeats } from "@/domain/character/featCatalog";
import { featMeetsLevelPrerequisite } from "@beholden/shared/domain/featEligibility";
import { scoresBeforeEachAsi, validAsiAllocation } from "@beholden/shared/domain/progressionRequirements";
import { UiText } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { Select } from "@/ui/Select";
import { C, withAlpha } from "@/lib/theme";
import type { PreparedSpellProgressionTable } from "@/types/preparedSpellProgression";
import { ABILITY_KEYS, ABILITY_LABELS } from "@/views/character-creator/constants/CharacterCreatorConstants";
import {
  featuresUpToLevelForSubclass,
  getSubclassLevel,
  getSubclassList,
  parseStartingEquipmentOptions,
  type StartingEquipmentOption,
} from "../utils/CharacterCreatorUtils";
import { NavButtons } from "../shared/CharacterCreatorParts";
import { EquipmentItemChoices, hasOpenEquipmentChoice } from "../shared/EquipmentItemChoices";
import {
  detailBoxStyle,
  headingStyle,
  inputStyle,
  labelStyle,
  sourceTagStyle,
} from "../shared/CharacterCreatorStyles";
import { PreparedSpellProgressionBlock } from "@/views/character/CharacterViewParts";
import { deriveRaceAbilityBonuses, getOptionalGroups, resolvedScores } from "@/views/character-creator/utils/CharacterCreatorFormUtils";
import type { CharacterCreatorStepRenderContext, StepRenderResult } from "./CharacterCreatorStepContext";

interface OptionalGroupLike {
  required?: boolean;
  level: number;
  name: string;
  exclusive: boolean;
  features: Array<{ name: string; text: string; selectionNames: string[]; preparedSpellProgression?: PreparedSpellProgressionTable[] }>;
}

function renderLevelStep({
  level,
  setLevel,
  minimumClassLevel = 1,
  onReduceClassLevel,
  subclass,
  setSubclass,
  showSubclass,
  subclassList,
  optGroups,
  optionConflicts = {},
  unresolvedOptionNames = [],
  chosenOptionals,
  toggleOptional,
  classEquipmentOptions,
  chosenClassEquipmentOption,
  chosenEquipmentItems,
  chooseEquipmentItem,
  needsStartingEquipment,
  chooseClassEquipmentOption,
  className,
  features,
  levelUpFeatChoices,
  levelUpScores,
  toggleLevelUpChoiceMode,
  toggleLevelUpAsiPoint,
  chooseLevelUpFeat,
  levelUpFeatConflict,
}: {
  level: number;
  setLevel: (value: number) => void;
  minimumClassLevel?: number;
  onReduceClassLevel?: () => void;
  subclass: string;
  setSubclass: (value: string) => void;
  showSubclass: boolean | null;
  subclassList: string[];
  optGroups: OptionalGroupLike[];
  optionConflicts?: Record<string, string[]>;
  unresolvedOptionNames?: string[];
  chosenOptionals: string[];
  toggleOptional: (selectionNames: string[], exclusive: boolean, groupFeatures: string[]) => void;
  classEquipmentOptions: StartingEquipmentOption[];
  chosenClassEquipmentOption: string | null;
  chosenEquipmentItems: Record<string, string[]>;
  chooseEquipmentItem: (choiceKey: string, itemId: string) => void;
  needsStartingEquipment: boolean;
  chooseClassEquipmentOption: (id: string) => void;
  className: string | null;
  features: Array<{ level: number; name: string; text: string; preparedSpellProgression?: PreparedSpellProgressionTable[] }>;
  levelUpFeatChoices: Array<{
    level: number;
    mode: "asi" | "feat" | null;
    selectedFeatId: string | null;
    options: Array<{ id: string; name: string }>;
    asiBonuses: Record<string, number>;
  }>;
  levelUpScores: Record<number, Record<string, number>>;
  toggleLevelUpChoiceMode: (level: number, mode: "asi" | "feat") => void;
  toggleLevelUpAsiPoint: (level: number, ability: string) => void;
  chooseLevelUpFeat: (level: number, featId: string) => void;
  levelUpFeatConflict: boolean;
}): { main: React.ReactNode; side: React.ReactNode } {
  const trimmedClassName = String(className ?? "").trim();
  const main = (
    <div>
      <h2 style={headingStyle}>{<UiText text={"Class Details"} namespace="playerUi" />}</h2>
      <div style={{ display: "flex", gap: 16, alignItems: "center", marginBottom: 20 }}>
        <label style={{ color: C.muted, fontWeight: 600 }}>{<UiText text={"Level"} namespace="playerUi" />}</label>
        <input
          type="number"
          min={minimumClassLevel}
          max={20}
          value={level}
          onChange={(e) => {
            const next = Math.min(20, Math.max(minimumClassLevel, Math.round(Number(e.target.value) || minimumClassLevel)));
            setLevel(next);
          }}
          style={{ ...inputStyle, width: 80 }}
        />
        {onReduceClassLevel && <button type="button" onClick={onReduceClassLevel} style={{ padding: "9px 12px", borderRadius: "var(--radius-ctrl)", border: `1px solid ${C.panelBorder}`, background: C.panelBg, color: C.muted, cursor: "pointer", fontWeight: 700 }}>
          Reduce a class level…
        </button>}
      </div>

      {showSubclass && (
        <div style={{ marginBottom: 20 }}>
          <label style={{ ...labelStyle }}>{<UiText text={"Subclass"} namespace="playerUi" />}</label>
          <Select value={subclass} onChange={(e) => setSubclass(e.target.value)} style={{ width: 280 }}>
            <option value="">{<UiText text={"— Choose subclass —"} namespace="playerUi" />}</option>
            {subclassList.map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
      )}

      {unresolvedOptionNames.length ? <div role="alert" style={{ color: C.accentHl, marginBottom: 12 }}>Unassigned saved choices: {unresolvedOptionNames.join(", ")}. They are kept until their class is resolved.</div> : null}
      {optGroups.map((grp) => {
        const names = grp.features.flatMap((feature) => feature.selectionNames);
        return (
          <div key={`${grp.level}:${grp.name}`} style={{ marginBottom: 20 }}>
            <div style={{ ...labelStyle, marginBottom: 8 }}>
              {<UiText text={"Level"} namespace="playerUi" />} {grp.level} — {grp.name}: {grp.exclusive ? <UiText text={"Choose one"} namespace="playerUi" /> : <UiText text={"Choose any"} namespace="playerUi" />}
            </div>
            {optionConflicts[grp.name] ? <div role="alert" style={{ color: C.accentHl, marginBottom: 8 }}>This saved choice is conflicting or unassigned. Choose the option for this class.</div> : null}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {grp.features.map((f) => {
                const chosen = f.selectionNames.every((name) => chosenOptionals.includes(name));
                return (
                  <button
                    key={f.name}
                    type="button"
                    onClick={() => toggleOptional(f.selectionNames, grp.exclusive, names)}
                    style={{
                      textAlign: "left",
                      padding: "11px 14px",
                      borderRadius: "var(--radius-ctrl)",
                      cursor: "pointer",
                      border: `1px solid ${chosen ? C.accentHl : C.panelBorder}`,
                      background: chosen ? withAlpha(C.accentHl, 0.15) : C.panelBg,
                      transition: "border-color 0.12s, background 0.12s",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: "var(--fs-medium)", color: chosen ? C.accentHl : C.text }}>{f.name}</div>
                    {f.text && (
                      <div style={{ color: C.muted, fontSize: "var(--fs-small)", marginTop: 3, lineHeight: 1.45 }}>
                        {f.text.replace(/Source:.*$/m, "").trim().slice(0, 140)}
                        {f.text.length > 140 ? "…" : ""}
                      </div>
                    )}
                    {f.preparedSpellProgression?.length ? (
                      <PreparedSpellProgressionBlock tables={f.preparedSpellProgression} compact accentColor={chosen ? C.accentHl : C.colorMagic} />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {levelUpFeatChoices.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ ...labelStyle, marginBottom: 8 }}>{<UiText text={"Level-Up Feats"} namespace="playerUi" />}</div>
          <div style={{ color: C.muted, fontSize: "var(--fs-small)", marginBottom: 10 }}>
            {<UiText text={"Review feats for each Ability Score Improvement level included in this character."} namespace="playerUi" />}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {levelUpFeatChoices.map((choice) => (
              <div key={choice.level}>
                <div style={{ fontSize: "var(--fs-small)", fontWeight: 700, color: C.accentHl, marginBottom: 6 }}>{<UiText text={"Level"} namespace="playerUi" />} {choice.level}</div>
                <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => toggleLevelUpChoiceMode(choice.level, "asi")}
                    style={{
                      padding: "7px 14px",
                      borderRadius: "var(--radius-ctrl)",
                      cursor: "pointer",
                      border: `1px solid ${choice.mode === "asi" ? C.accentHl : C.panelBorder}`,
                      background: choice.mode === "asi" ? withAlpha(C.accentHl, 0.15) : C.panelBg,
                      color: choice.mode === "asi" ? C.accentHl : withAlpha(C.muted, 0.7),
                      fontWeight: choice.mode === "asi" ? 700 : 500,
                      fontSize: "var(--fs-small)",
                    }}
                  >
                    {<UiText text={"Ability Score Improvement"} namespace="playerUi" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleLevelUpChoiceMode(choice.level, "feat")}
                    style={{
                      padding: "7px 14px",
                      borderRadius: "var(--radius-ctrl)",
                      cursor: "pointer",
                      border: `1px solid ${choice.mode === "feat" ? C.accentHl : C.panelBorder}`,
                      background: choice.mode === "feat" ? withAlpha(C.accentHl, 0.15) : C.panelBg,
                      color: choice.mode === "feat" ? C.accentHl : withAlpha(C.muted, 0.7),
                      fontWeight: choice.mode === "feat" ? 700 : 500,
                      fontSize: "var(--fs-small)",
                    }}
                  >
                    {<UiText text={"Level-Up Feat"} namespace="playerUi" />}
                  </button>
                </div>
                <Select
                  value={choice.selectedFeatId ?? ""}
                  onChange={(e) => chooseLevelUpFeat(choice.level, e.target.value)}
                  disabled={choice.mode !== "feat"}
                  style={{ width: "100%", maxWidth: 380, opacity: choice.mode === "feat" ? 1 : 0.55 }}
                >
                  <option value="">{<UiText text={"- Choose feat -"} namespace="playerUi" />}</option>
                  {choice.options.map((feat) => (
                    <option key={feat.id} value={feat.id}>{feat.name}</option>
                  ))}
                </Select>
                {choice.mode === "asi" && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
                    {ABILITY_KEYS.map((ability) => {
                      const current = levelUpScores[choice.level]?.[ability] ?? 10;
                      const bonus = choice.asiBonuses[ability] ?? 0;
                      const totalAssigned = Object.values(choice.asiBonuses).reduce((sum, value) => sum + value, 0);
                      const capped = current >= 20;
                      const blocked = bonus === 0 && (totalAssigned >= 2 || capped);
                      return (
                        <button
                          key={`${choice.level}:${ability}`}
                          type="button"
                          disabled={blocked}
                          onClick={() => toggleLevelUpAsiPoint(choice.level, ability)}
                          style={{
                            padding: "10px 8px",
                            borderRadius: "var(--radius-ctrl)",
                            textAlign: "center",
                            cursor: blocked ? "default" : "pointer",
                            border: `1px solid ${bonus > 0 ? C.accentHl : C.panelBorder}`,
                            background: bonus > 0 ? withAlpha(C.accentHl, 0.15) : C.panelBg,
                            color: blocked && bonus === 0 ? withAlpha(C.muted, 0.4) : C.text,
                          }}
                        >
                          <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginBottom: 3 }}>{ABILITY_LABELS[ability]}</div>
                          <div style={{ fontWeight: 800, fontSize: "var(--fs-medium)" }}>
                            {Math.min(20, current + bonus)}
                            {bonus > 0 ? <span style={{ fontSize: "var(--fs-small)", color: C.accentHl }}> +{bonus}</span> : null}
                          </div>
                          <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{capped && bonus === 0 ? <UiText text={"MAX"} namespace="playerUi" /> : bonus > 0 ? <UiText text={"Click to remove"} namespace="playerUi" /> : <UiText text={"Click to add"} namespace="playerUi" />}</div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
          {levelUpFeatConflict && (
            <div style={{ color: C.red, fontSize: "var(--fs-small)", marginTop: 10 }}>
              {<UiText text={"A non-repeatable feat has been selected more than once."} namespace="playerUi" />}
            </div>
          )}
        </div>
      )}

      {classEquipmentOptions.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ ...labelStyle, marginBottom: 8 }}>
            {<UiText text={"Class Starting Equipment"} namespace="playerUi" />} {trimmedClassName ? <span style={sourceTagStyle}>{trimmedClassName}</span> : null}
          </div>
          {classEquipmentOptions.length > 0 && (
            <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
              {classEquipmentOptions.map((option) => {
                const selected = chosenClassEquipmentOption === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => chooseClassEquipmentOption(option.id)}
                    style={{
                      padding: "4px 12px",
                      borderRadius: 20,
                      cursor: "pointer",
                      fontSize: "var(--fs-small)",
                      fontWeight: 600,
                      border: `1px solid ${selected ? C.accentHl : C.panelBorder}`,
                      background: selected ? withAlpha(C.accentHl, 0.18) : "transparent",
                      color: selected ? C.accentHl : C.muted,
                    }}
                  >
                    {<UiText text={"Option"} namespace="playerUi" />} {option.id}
                  </button>
                );
              })}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
              {classEquipmentOptions.map((option) => (
                <div
                  key={`class-eq-${option.id}`}
                  style={{
                    borderRadius: "var(--radius-ctrl)",
                    border: `1px solid ${chosenClassEquipmentOption === option.id ? `${C.accentHl}66` : "rgba(255,255,255,0.12)"}`,
                    background: chosenClassEquipmentOption === option.id ? "rgba(56,182,255,0.10)" : "rgba(255,255,255,0.03)",
                    padding: "8px 10px",
                  }}
                >
                  <div style={{ fontSize: "var(--fs-small)", fontWeight: 800, color: chosenClassEquipmentOption === option.id ? C.accentHl : C.text, marginBottom: 4 }}>
                    {<UiText text={"Option"} namespace="playerUi" />} {option.id}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {option.entries.map((entry, index) => (
                      <div key={`class-eq-${option.id}-${index}`} style={{ color: C.muted, fontSize: "var(--fs-small)", lineHeight: 1.45 }}>
                        {entry}
                      </div>
                    ))}
                  </div>
                  {chosenClassEquipmentOption === option.id && (
                    <EquipmentItemChoices option={option} chosen={chosenEquipmentItems} choose={chooseEquipmentItem} />
                  )}
                </div>
              ))}
          </div>
          {chosenClassEquipmentOption && classEquipmentOptions.length > 0 && (
            <div style={{ color: C.accentHl, fontSize: "var(--fs-small)", marginTop: 8 }}>
              {<UiText text={"Inventory will start with class option"} namespace="playerUi" />} {chosenClassEquipmentOption}.
            </div>
          )}
        </div>
      )}

      <NavButtons
        nextDisabled={
          (Boolean(showSubclass) && !subclass)
          || (classEquipmentOptions.length > 0 && !chosenClassEquipmentOption)
          || (needsStartingEquipment && hasOpenEquipmentChoice(classEquipmentOptions, chosenClassEquipmentOption, chosenEquipmentItems))
          || levelUpFeatChoices.some((choice) => (
            !choice.mode
            || (choice.mode === "feat" && !choice.selectedFeatId)
            || (choice.mode === "asi" && !validAsiAllocation(choice.asiBonuses, levelUpScores[choice.level]))
          ))
          || levelUpFeatConflict
          || optGroups.some((group) => group.required && !group.features.some((feature) => feature.selectionNames.every((name) => chosenOptionals.includes(name))))
        }
      />
    </div>
  );

  const side = (
    <div style={{ ...detailBoxStyle, maxHeight: 600, overflowY: "auto" }}>
      <div style={{ fontWeight: 700, marginBottom: 8, fontSize: "var(--fs-subtitle)", color: C.accentHl }}>{<UiText text={"Class Features — Level"} namespace="playerUi" />} {level}</div>
      {features.length === 0 && <div style={{ color: C.muted, fontSize: "var(--fs-small)" }}>{<UiText text={"No features yet. Select a class first."} namespace="playerUi" />}</div>}
      {features.map((f) => (
        <div key={`${f.level}:${f.name}`} style={{ marginBottom: 10 }}>
          <div style={{ fontWeight: 700, fontSize: "var(--fs-small)", color: C.accentHl }}>{<UiText text={"Lv"} namespace="playerUi" />}{f.level} · {f.name}</div>
          <div style={{ color: C.muted, fontSize: "var(--fs-small)", lineHeight: 1.4 }}>
            {f.text.replace(/Source:.*$/m, "").trim()}
          </div>
          {f.preparedSpellProgression?.length ? (
            <PreparedSpellProgressionBlock tables={f.preparedSpellProgression} compact accentColor={C.accentHl} />
          ) : null}
        </div>
      ))}
    </div>
  );
  return { main, side };
}

export function renderLevelFromContext(ctx: CharacterCreatorStepRenderContext): StepRenderResult {
  const subclassList = ctx.classDetail ? getSubclassList(ctx.classDetail) : [];
  const scNeeded = ctx.classDetail ? (getSubclassLevel(ctx.classDetail) ?? 99) : 99;
  const showSubclass = Boolean(ctx.classDetail && ctx.form.level >= scNeeded && subclassList.length > 0);
  const features = (ctx.classDetail ? featuresUpToLevelForSubclass(ctx.classDetail, ctx.form.level, ctx.form.subclass) : []).filter((f) => !f.hidden).map((f) => ({ ...f, text: f.text ?? "" }));
  const optGroups = ctx.classDetail
    ? getOptionalGroups(ctx.classDetail, ctx.form.level)
    : [];
  const classEquipmentOptions = parseStartingEquipmentOptions(ctx.classDetail?.equipmentOptions);
  const raceAbilityBonusesForLevelStep = deriveRaceAbilityBonuses(ctx.raceDetail, ctx.raceDetail?.parsedChoices?.abilityScoreChoice, ctx.form);
  const scoresBeforeLevelUpAsi = resolvedScores(ctx.form, ctx.selectedFeatGrantedAbilityBonuses, raceAbilityBonusesForLevelStep, ctx.selectedFeatAbilityMaximums, ctx.selectedFeatAbilityProgression?.filter((step) => ctx.form.chosenLevelUpFeats.some((entry) => entry.level === step.level && entry.type === "feat")));
  const levelUpScores = scoresBeforeEachAsi(scoresBeforeLevelUpAsi, ctx.levelUpFeatLevels, ctx.form.chosenLevelUpFeats);
  function toggleOptional(selectionNames: string[], exclusive: boolean, groupFeatures: string[]) {
    ctx.setForm((f) => {
      let next = [...f.chosenOptionals];
      const selected = selectionNames.every((name) => next.includes(name));
      if (exclusive) {
        next = next.filter((n) => !groupFeatures.includes(n));
        if (!selected) next.push(...selectionNames);
      } else {
        next = selected ? next.filter((n) => !selectionNames.includes(n)) : [...next, ...selectionNames];
      }
      return { ...f, chosenOptionals: Array.from(new Set(next)) };
    });
  }

  return renderLevelStep({
    level: ctx.form.level,
    setLevel: ctx.setLevel,
    minimumClassLevel: ctx.minimumClassLevel,
    onReduceClassLevel: ctx.onReduceClassLevel,
    subclass: ctx.form.subclass,
    setSubclass: (value) => ctx.setField("subclass", value),
    showSubclass,
    subclassList,
    optGroups,
    optionConflicts: ctx.form.classOptionChoiceConflicts,
    unresolvedOptionNames: ctx.form.unresolvedClassOptionNames,
    chosenOptionals: ctx.form.chosenOptionals,
    toggleOptional,
    classEquipmentOptions,
    chosenClassEquipmentOption: ctx.form.chosenClassEquipmentOption,
    chosenEquipmentItems: ctx.form.chosenFeatureChoices,
    chooseEquipmentItem: (key, itemId) => ctx.setForm((f) => ({ ...f, chosenFeatureChoices: { ...f.chosenFeatureChoices, [key]: [itemId] } })),
    // An existing character keeps its inventory, so an old one is not asked for this again.
    needsStartingEquipment: !ctx.isEditing,
    chooseClassEquipmentOption: (id) => ctx.setForm((f) => ({ ...f, chosenClassEquipmentOption: id })),
    className: ctx.classDetail?.name ?? null,
    features,
    levelUpFeatChoices: ctx.levelUpFeatLevels.map((level) => {
      const entry = ctx.form.chosenLevelUpFeats.find((candidate) => candidate.level === level);
      return {
        level,
        mode: entry?.type ?? null,
        selectedFeatId: entry?.featId ?? null,
        options: selectableFeats(ctx.availableLevelUpFeats, [entry?.featId]).filter((feat) => featMeetsLevelPrerequisite(feat.minimumLevel, entry?.characterLevel ?? level)),
        asiBonuses: entry?.abilityBonuses ?? {},
      };
    }),
    levelUpScores,
    toggleLevelUpChoiceMode: (level, mode) => ctx.setForm((f) => ({
      ...f,
      chosenLevelUpFeats: [
        ...f.chosenLevelUpFeats.filter((entry) => entry.level !== level),
        { ...f.chosenLevelUpFeats.find((entry) => entry.level === level), level, type: mode as "feat" | "asi" | undefined, featId: null, abilityBonuses: {} },
      ].sort((a, b) => a.level - b.level),
      chosenFeatOptions: Object.fromEntries(Object.entries(f.chosenFeatOptions).filter(([key]) => !key.startsWith(`levelupfeat:${level}:`))),
    })),
    toggleLevelUpAsiPoint: (level, ability) => ctx.setForm((f) => {
      const existing = f.chosenLevelUpFeats.find((entry) => entry.level === level);
      const bonuses = { ...(existing?.abilityBonuses ?? {}) };
      const assigned = Object.values(bonuses).reduce((sum, value) => sum + value, 0);
      const current = bonuses[ability] ?? 0;
      if (current >= 2) bonuses[ability] = current - 1;
      else if (current > 0 && assigned >= 2) {
        if (current === 1) delete bonuses[ability];
        else bonuses[ability] = current - 1;
      } else if (assigned < 2) bonuses[ability] = current + 1;
      return {
        ...f,
        chosenLevelUpFeats: [
          ...f.chosenLevelUpFeats.filter((entry) => entry.level !== level),
          { ...existing, level, type: "asi" as const, featId: null, abilityBonuses: bonuses },
        ].sort((a, b) => a.level - b.level),
      };
    }),
    chooseLevelUpFeat: (level, featId) => ctx.setForm((f) => ({
      ...f,
      chosenLevelUpFeats: [
        ...f.chosenLevelUpFeats.filter((entry) => entry.level !== level),
        { ...f.chosenLevelUpFeats.find((entry) => entry.level === level), level, type: "feat" as const, featId: featId || null, abilityBonuses: {} },
      ].sort((a, b) => a.level - b.level),
      chosenFeatOptions: featId
        ? f.chosenFeatOptions
        : Object.fromEntries(Object.entries(f.chosenFeatOptions).filter(([key]) => !key.startsWith(`levelupfeat:${level}:`))),
    })),
    levelUpFeatConflict: Boolean(ctx.levelUpFeatConflict),
  });
}
