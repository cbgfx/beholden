import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React, { useEffect, useRef, useState } from "react";
import { C } from "@/lib/theme";
import { RightDrawer } from "@/ui/RightDrawer";
import { MonsterStatblock } from "@beholden/shared/views/statblock/MonsterStatblock";
import type { CharacterCreature } from "@/views/character/CharacterSheetTypes";
import { accentButtonStyle, ghostButtonStyle } from "@beholden/shared/ui";

const numberInputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: C.bg,
  color: C.text,
  border: `1px solid ${C.panelBorder}`,
  borderRadius: "var(--radius-ctrl)",
  padding: "10px 12px",
  fontSize: "var(--fs-subtitle)",
  outline: "none",
};

const fieldLabelStyle: React.CSSProperties = {
  display: "grid",
  gap: 6,
  color: C.muted,
  fontSize: "var(--fs-small)",
  fontWeight: 700,
};

const textInputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: C.bg,
  color: C.text,
  border: `1px solid ${C.panelBorder}`,
  borderRadius: "var(--radius-ctrl)",
  padding: "10px 12px",
  fontSize: "var(--fs-subtitle)",
  outline: "none",
};

export function CharacterCreatureDrawer(props: {
  creature: CharacterCreature | null;
  calculatedStats?: { hpMax: number; ac: number } | null;
  monster: any | null;
  busy: boolean;
  error: string | null;
  accentColor: string;
  onClose: () => void;
  onSave: (creature: CharacterCreature) => Promise<void>;
  onDelete: (creatureId: string) => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const [draft, setDraft] = useState<CharacterCreature | null>(props.creature);

  const latestCreature = useRef(props.creature);
  useEffect(() => {
    if (JSON.stringify(latestCreature.current) === JSON.stringify(props.creature)) return;
    latestCreature.current = props.creature;
    setDraft(props.creature);
  }, [props.creature]);

  if (!props.creature || !draft) return null;

  return (
    <RightDrawer
      onClose={props.onClose}
      width="min(640px, 94vw)"
      title={
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ fontWeight: 900, fontSize: "var(--fs-title)", color: C.text }}>{draft.name}</div>
          <div style={{ color: C.muted, fontSize: "var(--fs-small)" }}>
            {draft.label?.trim() || props.monster?.name || "Creature"}
          </div>
        </div>
      }
      footer={
        <div style={{ display: "flex", gap: 10, justifyContent: "space-between" }}>
          <button
            type="button"
            onClick={() => props.onDelete(props.creature!.id)}
            style={ghostButtonStyle({
              textColor: C.red,
              borderColor: "rgba(239,68,68,0.28)",
              padding: "8px 14px",
              fontSize: "var(--fs-subtitle)",
              borderRadius: "var(--radius-ctrl)",
            })}
          >
            {translateUi("Remove Creature")}
          </button>
          <div style={{ display: "flex", gap: 10 }}>
            <button
              type="button"
              onClick={props.onClose}
              style={ghostButtonStyle({
                textColor: C.muted,
                borderColor: "rgba(255,255,255,0.14)",
                padding: "8px 14px",
                fontSize: "var(--fs-subtitle)",
                borderRadius: "var(--radius-ctrl)",
              })}
            >
              {translateUi("Cancel")}
            </button>
            <button
              type="button"
              onClick={async () => {
                await props.onSave({
                  ...draft,
                  hpCurrent: Math.max(0, Math.min(Math.max(1, Math.floor(Number(draft.hpMax) || 1)), Math.floor(Number(draft.hpCurrent) || 0))),
                  hpMax: Math.max(1, Math.floor(Number(draft.hpMax) || 1)),
                  ac: Math.max(1, Math.floor(Number(draft.ac) || 1)),
                });
                props.onClose();
              }}
              style={accentButtonStyle(props.accentColor, {
                textColor: "#081018",
                padding: "8px 14px",
                fontSize: "var(--fs-subtitle)",
                borderRadius: "var(--radius-ctrl)",
              })}
            >
              {translateUi("Save")}
            </button>
          </div>
        </div>
      }
    >
      <div style={{ display: "grid", gap: 14 }}>
        <div style={{ color: C.muted, fontSize: "var(--fs-small)", lineHeight: 1.5 }}>
          {translateUi("Manage this creature here. Its compendium stat block stays available below for reference while you track custom HP, AC, notes, and naming.")}
        </div>

        {props.calculatedStats && (
          <label style={{ ...fieldLabelStyle, display: "flex", alignItems: "center" }}>
            <input type="checkbox" checked={draft.statMode !== "manual"} onChange={(event) => {
              const automatic = event.target.checked;
              const stats = props.calculatedStats!;
              setDraft((prev) => prev ? {
                ...prev,
                ...(automatic ? stats : {}),
                statMode: automatic ? "owner" : "manual",
                hpCurrent: automatic ? Math.min(stats.hpMax, prev.hpCurrent) : prev.hpCurrent,
              } : prev);
            }} />
            {translateUi("Use owner stats for HP and AC")}
          </label>
        )}
        <div style={{ display: "grid", gap: 12 }}>
          <label style={fieldLabelStyle}>
            <span>{translateUi("Display Name")}</span>
            <input value={draft.name} onChange={(e) => setDraft((prev) => prev ? { ...prev, name: e.target.value } : prev)} style={textInputStyle} />
          </label>
          <label style={fieldLabelStyle}>
            <span>{translateUi("Label")}</span>
            <input value={draft.label ?? ""} onChange={(e) => setDraft((prev) => prev ? { ...prev, label: e.target.value } : prev)} placeholder={translateUi("Familiar, Pact Creature, Ranger Companion...")} style={textInputStyle} />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, color: C.muted, fontSize: "var(--fs-small)" }}>
            <input type="checkbox" checked={!!draft.friendly} onChange={(e) => setDraft((prev) => prev ? { ...prev, friendly: e.target.checked } : prev)} />
            {translateUi("Friendly to the party")}
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={fieldLabelStyle}>
              <span>{translateUi("HP Current")}</span>
              <input type="number" min={0} value={draft.hpCurrent} onChange={(e) => setDraft((prev) => prev ? { ...prev, hpCurrent: Number(e.target.value) || 0 } : prev)} style={numberInputStyle} />
            </label>
            <label style={fieldLabelStyle}>
              <span>{translateUi("HP Max")}</span>
              <input type="number" min={1} disabled={!!props.calculatedStats && draft.statMode !== "manual"} value={draft.hpMax} onChange={(e) => setDraft((prev) => prev ? { ...prev, hpMax: Number(e.target.value) || 1 } : prev)} style={numberInputStyle} />
            </label>
          </div>
          <label style={fieldLabelStyle}>
            <span>{translateUi("HP Details")}</span>
            <input value={draft.hpDetails ?? ""} onChange={(e) => setDraft((prev) => prev ? { ...prev, hpDetails: e.target.value } : prev)} placeholder={translateUi("Temporary HP, special notes, form-specific details...")} style={textInputStyle} />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={fieldLabelStyle}>
              <span>{translateUi("Armor Class")}</span>
              <input type="number" min={1} disabled={!!props.calculatedStats && draft.statMode !== "manual"} value={draft.ac} onChange={(e) => setDraft((prev) => prev ? { ...prev, ac: Number(e.target.value) || 1 } : prev)} style={numberInputStyle} />
            </label>
            <label style={fieldLabelStyle}>
              <span>{translateUi("AC Details")}</span>
              <input value={draft.acDetails ?? ""} onChange={(e) => setDraft((prev) => prev ? { ...prev, acDetails: e.target.value } : prev)} placeholder={translateUi("Natural armor, barding, shield...")} style={textInputStyle} />
            </label>
          </div>
          <label style={fieldLabelStyle}>
            <span>{translateUi("Notes")}</span>
            <textarea value={draft.notes ?? ""} onChange={(e) => setDraft((prev) => prev ? { ...prev, notes: e.target.value } : prev)} rows={5} placeholder={translateUi("Commands, summon duration, ownership, tactics...")} style={{ ...textInputStyle, resize: "vertical", minHeight: 120, fontFamily: "inherit", lineHeight: 1.5 }} />
          </label>
        </div>

        <div style={{ height: 1, background: C.panelBorder }} />

        {props.busy ? (
          <div style={{ color: C.muted }}>{translateUi("Loading compendium stat block...")}</div>
        ) : props.error ? (
          <div style={{ color: C.red }}>{props.error}</div>
        ) : (
          <MonsterStatblock monster={props.monster} />
        )}
      </div>
    </RightDrawer>
  );
}
