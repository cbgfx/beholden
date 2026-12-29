import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useEffect, useState } from "react";
import type { CharacterClassDetailSelection } from "@/views/character/CharacterViewTypes";
import type { TaggedItem } from "@/views/character/CharacterSheetTypes";
import { normalizeSpellTrackingKey as keyOf } from "@/views/character/CharacterSheetUtils";
import { fetchLevelUpSpellOptions } from "@/views/level-up/fetchLevelUpSpellOptions";
import { ModalFrame } from "@beholden/shared/ui/ModalFrame";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { SectionTitle } from "@/ui/SectionTitle";

const paragraph: React.CSSProperties = { margin: 0, lineHeight: 1.5, fontSize: "var(--fs-medium)" };

type SpellOption = { id: string; name: string; level: number };
type ClassState = { classEntryId: string; preparedLimit: number; preparedSpells: string[] };

export function restPreparationLimit(selection: CharacterClassDetailSelection): number | null {
  if (selection.detail.preparedSpellChanges !== "long_rest") return null;
  return selection.detail.preparedSpellChangeLimit ?? Infinity;
}

export function validRestPreparation(before: string[], after: string[], capacity: number, changes: number): boolean {
  return (!Number.isFinite(changes) || after.length === before.length)
    && after.length <= capacity
    && after.filter((key) => !before.includes(key)).length <= changes
    && before.filter((key) => !after.includes(key)).length <= changes;
}

export function LongRestSpellPreparation({ selections, classStates, spells, forcedKeys, ruleset, onSave, onClose }: {
  selections: CharacterClassDetailSelection[];
  classStates: ClassState[];
  spells: TaggedItem[];
  forcedKeys: ReadonlySet<string>;
  ruleset: "5e" | "5.5e";
  onSave: (spells: TaggedItem[]) => Promise<void>;
  onClose: () => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const eligible = selections.filter((selection) => restPreparationLimit(selection) !== null
    && classStates.some((state) => state.classEntryId === selection.entry.id && state.preparedLimit > 0));
  const fallbackClassId = classStates.find((state) => state.preparedLimit > 0)?.classEntryId;
  const ownerOf = (spell: TaggedItem) => spell.classEntryId || fallbackClassId;
  const [options, setOptions] = useState<Record<string, SpellOption[]>>({});
  const [chosen, setChosen] = useState<Record<string, string[]>>(() => Object.fromEntries(classStates.map((state) =>
    [state.classEntryId, state.preparedSpells.filter((key) => !forcedKeys.has(key))])));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    Promise.all(eligible.map(async ({ entry, detail }) => {
      const slots = [...detail.autolevels].filter((row) => row.level <= entry.level).sort((a, b) => b.level - a.level)
        .find((row) => row.slots?.some((count, level) => level > 0 && count > 0))?.slots ?? [];
      const maxLevel = Math.max(0, ...slots.map((count, level) => count > 0 ? level : 0));
      const rows = maxLevel ? await fetchLevelUpSpellOptions<SpellOption>(`classes=${encodeURIComponent(detail.name)}&minLevel=1&maxLevel=${maxLevel}&lite=1&excludeSpecial=1&ruleset=${ruleset}`) : [];
      const book = new Set(spells.filter((spell) => ownerOf(spell) === entry.id).map((spell) => keyOf(spell.name)));
      return [entry.id, rows.filter((spell) => !forcedKeys.has(keyOf(spell.name)) && (!detail.prepareFromSpellbook || book.has(keyOf(spell.name))))] as const;
    })).then((rows) => { if (active) setOptions(Object.fromEntries(rows)); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load spells."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The prompt uses the character and class snapshot from the completed rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  const valid = eligible.every((selection) => {
    const state = classStates.find((row) => row.classEntryId === selection.entry.id)!;
    const before = state.preparedSpells.filter((key) => !forcedKeys.has(key));
    return validRestPreparation(before, chosen[selection.entry.id] ?? [], state.preparedLimit, restPreparationLimit(selection)!);
  });
  async function save() {
    if (!valid || loading || saving) return;
    setSaving(true); setError(null);
    try {
      let next = [...spells];
      for (const { entry, detail } of eligible) {
        const selected = new Set(chosen[entry.id] ?? []);
        next = next.map((spell) => {
          const belongs = ownerOf(spell) === entry.id;
          const key = keyOf(spell.name);
          if (!belongs || forcedKeys.has(key)) return spell;
          const isLeveled = (options[entry.id] ?? []).some((option) => keyOf(option.name) === key)
            || classStates.find((row) => row.classEntryId === entry.id)?.preparedSpells.includes(key);
          return isLeveled ? { ...spell, prepared: selected.has(key) } : spell;
        });
        for (const option of options[entry.id] ?? []) {
          if (!selected.has(keyOf(option.name)) || next.some((spell) => keyOf(spell.name) === keyOf(option.name) && ownerOf(spell) === entry.id)) continue;
          next.push({ ...option, source: detail.name, sourceKey: `class:${entry.id}`, classEntryId: entry.id, prepared: true });
        }
      }
      await onSave(next);
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save spells."); }
    finally { setSaving(false); }
  }
  return <ModalFrame isOpen title={translateUi("Prepare spells after your Long Rest")} onClose={() => { if (!saving) onClose(); }} width={640} height="auto">
    <div style={{ display: "grid", gap: 12, padding: 14 }}>
      <p style={paragraph}>{translateUi("Your rest is complete. Keep your spells or choose replacements. Always-prepared spells and cantrips stay unchanged.")}</p>
      {loading ? <p style={paragraph}>{translateUi("Loading eligible spells…")}</p> : eligible.map((selection) => {
        const state = classStates.find((row) => row.classEntryId === selection.entry.id)!;
        const selected = chosen[selection.entry.id] ?? [];
        const limit = restPreparationLimit(selection)!;
        return <fieldset key={selection.entry.id} disabled={saving} style={{ minWidth: 0, margin: 0, padding: "9px 12px", border: 0, borderRadius: "var(--radius-panel)", background: C.panelBg }}>
          <SectionTitle>{selection.detail.name}: {selected.length}/{state.preparedLimit} prepared</SectionTitle>
          <p style={{ ...paragraph, marginBottom: 6 }}>{Number.isFinite(limit) ? translateUi("Replace up to {{count}} spell(s) per Long Rest.", { count: limit }) : translateUi("Change any of your prepared spells.")}</p>
          {Array.from(new Map([...(options[selection.entry.id] ?? []), ...spells.filter((spell) => ownerOf(spell) === selection.entry.id && state.preparedSpells.includes(keyOf(spell.name)) && !forcedKeys.has(keyOf(spell.name)))].map((spell) => [keyOf(spell.name), spell])).values()).map((spell) => {
            const key = keyOf(spell.name);
            return <label key={key} className="character-hover-row" style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", cursor: "pointer" }}><input type="checkbox" checked={selected.includes(key)} onChange={() => setChosen((prev) => ({ ...prev, [selection.entry.id]: selected.includes(key) ? selected.filter((item) => item !== key) : [...selected, key] }))} /> {spell.name}</label>;
          })}
        </fieldset>;
      })}
      {!valid && <p role="alert" style={{ ...paragraph, color: C.red }}>{translateUi("Stay within each class’s prepared spell count and replacement limit.")}</p>}
      {error && <p role="alert" style={{ ...paragraph, color: C.red }}>{error} <Button variant="ghost" onClick={() => setAttempt((value) => value + 1)}>{translateUi("Reload options")}</Button></p>}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}><Button variant="ghost" disabled={saving} onClick={onClose}>{translateUi("Keep current spells")}</Button><Button variant="primary" disabled={!valid || loading || saving || !!error} onClick={() => { void save(); }}>{saving ? translateUi("Saving…") : translateUi("Save prepared spells")}</Button></div>
    </div>
  </ModalFrame>;
}
