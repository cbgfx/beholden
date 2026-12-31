import React from "react";
import { UiText } from "@beholden/shared/i18n/useUiTranslation";
import { C, withAlpha } from "@/lib/theme";
import type { StartingEquipmentOption } from "../utils/CharacterCreatorUtils";
import { chosenEquipmentEntries, describeEntries } from "../utils/CharacterCreatorEquipmentParseUtils";

export function choiceButtonStyle(selected: boolean, locked = false): React.CSSProperties {
  return {
    padding: "6px 14px",
    borderRadius: 6,
    fontSize: "var(--fs-subtitle)",
    cursor: locked ? "default" : "pointer",
    border: `1px solid ${selected ? C.accentHl : C.panelBorder}`,
    background: selected ? withAlpha(C.accentHl, 0.18) : C.panelBg,
    color: selected ? C.accentHl : locked ? withAlpha(C.muted, 0.35) : C.text,
    fontWeight: selected ? 700 : 400,
  };
}

function ChoiceRow({ label, options, selected, onPick }: {
  label?: string;
  options: Array<{ id: string; label: string }>;
  selected: string | undefined;
  onPick: (id: string) => void;
}) {
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ color: C.text, fontSize: "var(--fs-small)", fontWeight: 700, marginBottom: 6 }}>
        {<UiText text={label ? "Choose" : "Choose one"} namespace="playerUi" />} {label}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {options.map((option) => (
          <button key={option.id} type="button" onClick={() => onPick(option.id)} style={choiceButtonStyle(selected === option.id)}>
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function nameFromId(itemId: string): string {
  return itemId.replace(/^i_/, "").split("_").map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join(" ");
}

/** The picks inside a starting equipment package: which bundle, which Holy Symbol, which simple weapon. */
export function EquipmentItemChoices({ option, chosen, choose }: {
  option: StartingEquipmentOption;
  chosen: Record<string, string[]>;
  choose: (choiceKey: string, itemId: string) => void;
}) {
  return <>
    {option.structuredEntries?.map((entry) => {
      // A picked bundle can hold picks of its own ("any simple weapon"); they follow right below it.
      const itemChoices = chosenEquipmentEntries([entry], chosen).filter((inner) => inner.kind === "itemChoice").map((inner) => (
        <ChoiceRow key={inner.choiceKey} label={inner.sourceLabel} selected={chosen[inner.choiceKey]?.[0]} onPick={(id) => choose(inner.choiceKey, id)}
          options={inner.itemIds.map((id) => ({ id, label: inner.itemNames?.[id] ?? nameFromId(id) }))} />
      ));
      return entry.kind === "packageChoice" ? (
        <React.Fragment key={entry.choiceKey}>
          <ChoiceRow selected={chosen[entry.choiceKey]?.[0]} onPick={(id) => choose(entry.choiceKey, id)}
            options={entry.packages.map((bundle) => ({ id: bundle.id, label: describeEntries(bundle.entries) }))} />
          {itemChoices}
        </React.Fragment>
      ) : itemChoices;
    })}
  </>;
}

/** True while the chosen package still has such a pick open. */
export function hasOpenEquipmentChoice(options: StartingEquipmentOption[], optionId: string | null, chosen: Record<string, string[]>): boolean {
  const entries = options.find((option) => option.id === optionId)?.structuredEntries ?? [];
  if (entries.some((entry) => entry.kind === "packageChoice" && !entry.packages.some((bundle) => bundle.id === chosen[entry.choiceKey]?.[0]))) return true;
  return chosenEquipmentEntries(entries, chosen).some((entry) => {
    if (entry.kind !== "itemChoice") return false;
    const selected = chosen[entry.choiceKey] ?? [];
    return selected.length !== 1 || !entry.itemIds.includes(selected[0]);
  });
}
