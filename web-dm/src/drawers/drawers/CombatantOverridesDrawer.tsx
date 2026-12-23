import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { theme } from "@/theme/theme";
import { useStore, type DrawerState } from "@/store";
import type { DrawerContent } from "@/drawers/types";
import { changedFields, useFillOnce } from "@/drawers/useFillOnce";
import { putEncounterCombatant } from "@/services/encounterApi";

type OverridesDrawerState = Exclude<Extract<DrawerState, { type: "combatantOverrides"; encounterId: string; combatantId: string }>, null>;

function digitsOrEmpty(v: string) {
  return v.replace(/[^0-9-]/g, "");
}

export function CombatantOverridesDrawer(props: {
  drawer: OverridesDrawerState;
  close: () => void;
  refreshEncounter: (eid: string | null) => Promise<void>;
}): DrawerContent {
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const [initiative, setInitiative] = React.useState("");
  const [color, setColor] = React.useState("");
  const [friendly, setFriendly] = React.useState(false);
  const [acBonus, setAcBonus] = React.useState("0");
  const [tempHp, setTempHp] = React.useState("0");
  const [hpMaxBonus, setHpMaxBonus] = React.useState("0");

  const combatant = React.useMemo(
    () => state.combatants.find((x) => x.id === props.drawer.combatantId),
    [props.drawer.combatantId, state.combatants]
  );

  // What the boxes were filled with, so a save can tell which of them the DM changed.
  const form = { initiative, color, friendly, acBonus, tempHp, hpMaxBonus };
  const loaded = React.useRef<typeof form | null>(null);
  useFillOnce(props.drawer, combatant, (c) => {
    const next: typeof form = {
      initiative: c.initiative != null ? String(c.initiative) : "",
      color: String(c.color ?? ""),
      friendly: Boolean(c.friendly),
      acBonus: String(c.overrides.acBonus ?? 0),
      tempHp: String(c.overrides.tempHp ?? 0),
      hpMaxBonus: String(c.overrides.hpMaxBonus ?? 0),
    };
    loaded.current = next;
    setInitiative(next.initiative);
    setColor(next.color);
    setFriendly(next.friendly);
    setAcBonus(next.acBonus);
    setTempHp(next.tempHp);
    setHpMaxBonus(next.hpMaxBonus);
  });

  const submit = async () => {
    const d = props.drawer;
    if (!combatant) { props.close(); return; }
    const changed = changedFields(loaded.current, form);
    const bonuses = {
      ...(changed.acBonus !== undefined ? { acBonus: Number(changed.acBonus) || 0 } : {}),
      ...(changed.tempHp !== undefined ? { tempHp: Number(changed.tempHp) || 0 } : {}),
      ...(changed.hpMaxBonus !== undefined ? { hpMaxBonus: Number(changed.hpMaxBonus) || 0 } : {}),
    };
    const patch = {
      ...(changed.initiative !== undefined ? { initiative: changed.initiative.trim() === "" ? null : Number(changed.initiative) } : {}),
      ...(changed.color ? { color: changed.color } : {}),
      ...(changed.friendly !== undefined ? { friendly: changed.friendly } : {}),
      // Bonuses are saved together, so the ones not touched here are taken as they are now.
      ...(Object.keys(bonuses).length > 0 ? { overrides: { ...combatant.overrides, ...bonuses } } : {}),
    };
    if (Object.keys(patch).length > 0) await putEncounterCombatant(d.encounterId, d.combatantId, patch);
    props.close();
  };

  const showMonsterFields = combatant?.baseType === "monster";

  return {
    body: (
      <div style={{ display: "grid", gap: 12 }}>
        <div>
          <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Initiative")}</div>
          <Input value={initiative} onChange={(e) => setInitiative(digitsOrEmpty(e.target.value))} placeholder="0" />
        </div>

        {showMonsterFields ? (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Friendly")}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button variant={friendly ? "primary" : "ghost"} onClick={() => setFriendly(true)} style={{ padding: "6px 10px" }}>
                  {translateUi("Friendly")}
                </Button>
                <Button variant={!friendly ? "danger" : "ghost"} onClick={() => setFriendly(false)} style={{ padding: "6px 10px" }}>
                  {translateUi("Hostile")}
                </Button>
              </div>
            </div>
            <div>
              <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Color Label")}</div>
              <ColorChips value={color} onChange={setColor} />
            </div>
          </div>
        ) : null}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("AC bonus")}</div>
            <Input value={acBonus} onChange={(e) => setAcBonus(digitsOrEmpty(e.target.value))} placeholder="0" inputMode="numeric" />
          </div>
          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Temp HP")}</div>
            <Input value={tempHp} onChange={(e) => setTempHp(digitsOrEmpty(e.target.value))} placeholder="0" inputMode="numeric" />
          </div>
        </div>

        <div>
          <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("HP Modifier")}</div>
          <Input value={hpMaxBonus} onChange={(e) => setHpMaxBonus(digitsOrEmpty(e.target.value))} placeholder="0" inputMode="numeric" />
        </div>
      </div>
    ),
    footer: (
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={props.close}>
          {translateUi("Cancel")}
        </Button>
        <Button onClick={submit}>{translateUi("Save")}</Button>
      </div>
    )
  };
}

const TAG_PALETTE = [
  "#26c6da", "#7dc56d", "#ff5d5d", "#f4d35e", "#ff9e4a", "#c77dff", "#ffffff",
];

function ColorChips(props: { value: string; onChange: (v: string) => void }) {
  const options = TAG_PALETTE;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => props.onChange(props.value === c ? "" : c)}
          title={c}
          style={{
            width: 22,
            height: 22,
            borderRadius: 999,
            border: `1px solid ${theme.colors.panelBorder}`,
            background: c,
            boxShadow: props.value === c ? `0 0 0 2px ${theme.colors.accentHighlight}` : "none",
            cursor: "pointer"
          }}
        />
      ))}
    </div>
  );
}
