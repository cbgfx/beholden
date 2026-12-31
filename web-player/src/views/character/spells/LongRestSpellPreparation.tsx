import { togglePillStyle } from "@beholden/shared/ui";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { Fragment, useEffect, useRef, useState } from "react";
import type { CharacterClassDetailSelection } from "@/views/character/CharacterViewTypes";
import type { TaggedItem } from "@/views/character/CharacterSheetTypes";
import { normalizeSpellTrackingKey as keyOf } from "@/views/character/CharacterSheetUtils";
import { Select } from "@/ui/Select";
import type { CantripSwap } from "@/views/character/combat/sheetSpellChanges";
import { fetchLevelUpSpellOptions } from "@/views/level-up/fetchLevelUpSpellOptions";
import { ModalFrame } from "@beholden/shared/ui/ModalFrame";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { SectionTitle } from "@/ui/SectionTitle";

const paragraph: React.CSSProperties = { margin: 0, lineHeight: 1.5, fontSize: "var(--fs-medium)" };

type SpellOption = {
  id: string; name: string; level: number;
  text?: string | null; time?: string | null; range?: string | null; duration?: string | null;
  components?: string | null; school?: string | null; concentration?: boolean; ritual?: boolean;
};

function SpellPreview({ spell }: { spell: SpellOption }) {
  const t = useUiTranslation("playerUi");
  const facts = [
    [t("Casting Time"), spell.time],
    [t("Range"), spell.range],
    [t("Duration"), spell.duration],
    [t("Components"), spell.components],
  ].filter(([, value]) => value);
  return (
    <aside aria-label={spell.name} aria-live="polite" style={{
      background: C.chrome, borderRadius: "var(--radius-panel)", padding: 14, minWidth: 0,
      overflowWrap: "anywhere", overflowY: "auto", maxHeight: "55dvh", boxSizing: "border-box",
    }}>
      <h3 style={{ margin: 0, fontSize: "var(--fs-title)", color: C.text }}>{spell.name}</h3>
      <div style={{ marginTop: 4, fontSize: "var(--fs-small)", color: C.muted }}>
        {[t("Level {{value1}}", { value1: spell.level }), spell.school, spell.concentration && t("Concentration"),
          spell.ritual && t("ritual")].filter(Boolean).join(" \u00b7 ")}
      </div>
      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: "var(--fs-small)" }}>
        {facts.map(([label, value]) => (
          <Fragment key={label}>
            <dt style={{ color: C.muted }}>{label}</dt>
            <dd style={{ margin: 0 }}>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <p style={{ ...paragraph, whiteSpace: "pre-line", fontSize: "var(--fs-subtitle)", lineHeight: 1.6 }}>
        {spell.text || t("No description available.")}
      </p>
    </aside>
  );
}
type ClassState = { classEntryId: string; preparedLimit: number; preparedSpells: string[]; chosenCantrips?: string[] };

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
  onSave: (spells: TaggedItem[], cantripSwaps?: CantripSwap[]) => Promise<void>;
  onClose: () => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const eligible = selections.filter((selection) => restPreparationLimit(selection) !== null
    && classStates.some((state) => state.classEntryId === selection.entry.id && state.preparedLimit > 0));
  const fallbackClassId = classStates.find((state) => state.preparedLimit > 0)?.classEntryId;
  const ownerOf = (spell: TaggedItem) => spell.classEntryId || fallbackClassId;
  const narrow = useIsNarrow("(max-width: 760px)");
  const activeButton = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<{ classId: string; key: string } | null>(null);
  const [options, setOptions] = useState<Record<string, SpellOption[]>>({});
  const [chosen, setChosen] = useState<Record<string, string[]>>(() => Object.fromEntries(classStates.map((state) =>
    [state.classEntryId, state.preparedSpells.filter((key) => !forcedKeys.has(key))])));
  // A Wizard may also trade one cantrip after a Long Rest: per class, the old one and the new one.
  const [cantrips, setCantrips] = useState<Record<string, SpellOption[]>>({});
  const [swaps, setSwaps] = useState<Record<string, { from: string; to: string }>>({});
  const swapsCantrips = ({ entry, detail }: CharacterClassDetailSelection) =>
    detail.cantripReplacement?.on === "long_rest" && entry.level >= detail.cantripReplacement.fromLevel;
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    const loadCantrips = Promise.all(eligible.filter(swapsCantrips).map(async ({ entry, detail }) => [
      entry.id,
      await fetchLevelUpSpellOptions<SpellOption>(`classes=${encodeURIComponent(detail.name)}&level=0&lite=1&excludeSpecial=1&ruleset=${ruleset}`),
    ] as const));
    Promise.all(eligible.map(async ({ entry, detail }) => {
      const slots = [...detail.autolevels].filter((row) => row.level <= entry.level).sort((a, b) => b.level - a.level)
        .find((row) => row.slots?.some((count, level) => level > 0 && count > 0))?.slots ?? [];
      const maxLevel = Math.max(0, ...slots.map((count, level) => count > 0 ? level : 0));
      const rows = maxLevel ? await fetchLevelUpSpellOptions<SpellOption>(`classes=${encodeURIComponent(detail.name)}&minLevel=1&maxLevel=${maxLevel}&lite=1&includeText=1&excludeSpecial=1&ruleset=${ruleset}`) : [];
      const book = new Set(spells.filter((spell) => ownerOf(spell) === entry.id).map((spell) => keyOf(spell.name)));
      return [entry.id, rows.filter((spell) => !forcedKeys.has(keyOf(spell.name)) && (!detail.prepareFromSpellbook || book.has(keyOf(spell.name))))] as const;
    })).then(async (rows) => {
      const cantripRows = await loadCantrips;
      if (!active) return;
      setOptions(Object.fromEntries(rows));
      setCantrips(Object.fromEntries(cantripRows));
    })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load spells."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The prompt uses the character and class snapshot from the completed rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  useEffect(() => {
    if (narrow && preview) activeButton.current?.scrollIntoView?.({ block: "start" });
  }, [narrow, preview]);
  const previewSpell = preview
    ? options[preview.classId]?.find(spell => keyOf(spell.name) === preview.key)
    : eligible.flatMap(({ entry }) => (options[entry.id] ?? []).filter(spell =>
        chosen[entry.id]?.includes(keyOf(spell.name))))[0];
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
      const cantripSwaps = Object.entries(swaps).flatMap(([classEntryId, { from, to }]) => {
        const chosenCantrip = cantrips[classEntryId]?.find((option) => option.id === to);
        return from && chosenCantrip ? [{ classEntryId, from, to: { id: chosenCantrip.id, name: chosenCantrip.name } }] : [];
      });
      await onSave(next, cantripSwaps);
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save spells."); }
    finally { setSaving(false); }
  }
  return <ModalFrame isOpen title={translateUi("Prepare spells after your Long Rest")} onClose={() => { if (!saving) onClose(); }} width={1000} height="auto">
    <div style={{ display: "grid", gap: 12, padding: 14 }}>
      <p style={paragraph}>{eligible.some(swapsCantrips)
        ? translateUi("Your rest is complete. Keep your spells or choose replacements. Always-prepared spells stay unchanged.")
        : translateUi("Your rest is complete. Keep your spells or choose replacements. Always-prepared spells and cantrips stay unchanged.")}</p>
      <div style={{ display: "grid", gridTemplateColumns: narrow ? "minmax(0, 1fr)" : "minmax(0, 2fr) minmax(0, 3fr)", gap: 12, alignItems: "start" }}>
        <div style={{ minWidth: 0, maxHeight: "55dvh", overflowY: "auto" }}>
          {loading ? <p style={paragraph}>{translateUi("Loading eligible spells…")}</p> : eligible.map((selection) => {
            const state = classStates.find((row) => row.classEntryId === selection.entry.id)!;
            const selected = chosen[selection.entry.id] ?? [];
            const limit = restPreparationLimit(selection)!;
            return <fieldset key={selection.entry.id} disabled={saving} style={{ minWidth: 0, margin: 0, padding: "9px 12px", border: 0, borderRadius: "var(--radius-panel)", background: C.panelBg }}>
              {swapsCantrips(selection) && (state.chosenCantrips ?? []).length > 0 && (() => {
                const id = selection.entry.id;
                const swap = swaps[id] ?? { from: "", to: "" };
                const list = cantrips[id] ?? [];
                const known = new Set(spells.map((spell) => keyOf(spell.name)));
                return <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                  <SectionTitle>{translateUi("Replace a cantrip (optional)")}</SectionTitle>
                  <Select aria-label={translateUi("Replace a cantrip (optional)")} value={swap.from}
                    onChange={(event) => setSwaps((prev) => ({ ...prev, [id]: { from: event.target.value, to: "" } }))}>
                    <option value="">{translateUi("Keep existing cantrips")}</option>
                    {(state.chosenCantrips ?? []).map((value) => <option key={value} value={value}>{list.find((option) => option.id === value)?.name ?? value}</option>)}
                  </Select>
                  {swap.from && <Select aria-label={translateUi("New cantrip")} value={swap.to}
                    onChange={(event) => setSwaps((prev) => ({ ...prev, [id]: { ...swap, to: event.target.value } }))}>
                    <option value="">{translateUi("Choose the new cantrip")}</option>
                    {list.filter((option) => !known.has(keyOf(option.name))).map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </Select>}
                </div>;
              })()}
              <SectionTitle>{selection.detail.name}: {selected.length}/{state.preparedLimit} prepared</SectionTitle>
              <p style={{ ...paragraph, marginBottom: 6 }}>{Number.isFinite(limit) ? translateUi("Replace up to {{count}} spell(s) per Long Rest.", { count: limit }) : translateUi("Change any of your prepared spells.")}</p>
              {Array.from(new Map([...(options[selection.entry.id] ?? []), ...spells.filter((spell) => ownerOf(spell) === selection.entry.id && state.preparedSpells.includes(keyOf(spell.name)) && !forcedKeys.has(keyOf(spell.name)))].map((spell) => [keyOf(spell.name), spell])).values()).map((spell) => {
                const key = keyOf(spell.name);
                const prepared = selected.includes(key);
                const added = prepared && !state.preparedSpells.includes(key);
                const color = added ? C.colorGold : C.accentHl;
                const active = preview?.classId === selection.entry.id && preview.key === key;
                return (
                  <Fragment key={key}>
                    <button ref={active ? activeButton : undefined} type="button" aria-pressed={prepared}
                      className="character-hover-row"
                      style={{ ...togglePillStyle(prepared, color, C.panelBorder, C.text),
                        display: "flex", alignItems: "center", gap: 10, width: "100%",
                        borderRadius: "var(--radius-ctrl)", padding: "6px 10px", marginBlock: 3,
                        fontSize: "var(--fs-medium)", textAlign: "left", fontWeight: prepared ? 700 : 400,
                        ...(prepared ? {} : { background: "transparent", borderColor: "transparent" }),
                      }}
                      onClick={() => {
                        if (!prepared) setPreview({ classId: selection.entry.id, key });
                        else if (active) setPreview(null);
                        setChosen(prev => {
                          const id = selection.entry.id;
                          const list = prev[id] ?? [];
                          return { ...prev, [id]: list.includes(key) ? list.filter(item => item !== key) : [...list, key] };
                        });
                      }}
                    >
                      <span aria-hidden="true" style={{ width: "1em", textAlign: "center", color: prepared ? color : C.muted }}>
                        {prepared ? "\u2713" : "+"}
                      </span>
                      {spell.name}
                      {added && <span style={{ marginLeft: "auto", fontSize: "var(--fs-tiny)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{translateUi("New")}</span>}
                    </button>
                    {narrow && active && previewSpell && <SpellPreview spell={previewSpell} />}
                  </Fragment>
                );
              })}
            </fieldset>;
          })}
        </div>
        {!narrow && (previewSpell ? <SpellPreview key={previewSpell.id} spell={previewSpell} /> : <div />)}
      </div>
      {!valid && <p role="alert" style={{ ...paragraph, color: C.red }}>{translateUi("Stay within each class’s prepared spell count and replacement limit.")}</p>}
      {error && <p role="alert" style={{ ...paragraph, color: C.red }}>{error} <Button variant="ghost" onClick={() => setAttempt((value) => value + 1)}>{translateUi("Reload options")}</Button></p>}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}><Button variant="ghost" disabled={saving} onClick={onClose}>{translateUi("Keep current spells")}</Button><Button variant="primary" disabled={!valid || loading || saving || !!error} onClick={() => { void save(); }}>{saving ? translateUi("Saving…") : translateUi("Save prepared spells")}</Button></div>
    </div>
  </ModalFrame>;
}
