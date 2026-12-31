import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { monsterPath } from "@beholden/shared/domain/compendium/monsterPath";
import { api } from "@/services/api";
import { theme } from "@/theme/theme";
import { useStore, type DrawerState } from "@/store";
import type { DrawerContent } from "@/drawers/types";
import { changedFields, useFillOnce } from "@/drawers/useFillOnce";
import { MonsterActions } from "@/views/CombatView/components/MonsterActions";
import type { AttackOverride } from "@/domain/types/domain";
import type { MonsterDetail } from "@/domain/types/compendium";
import { putEncounterCombatant } from "@/services/encounterApi";
import { TextArea } from "@/ui/TextArea";

type CombatantDrawerState = Exclude<Extract<DrawerState, { type: "editCombatant"; encounterId: string; combatantId: string }>, null>;

export function CombatantDrawer(props: {
  drawer: CombatantDrawerState;
  close: () => void;
  refreshEncounter: (eid: string | null) => Promise<void>;
}): DrawerContent {
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const [label, setLabel] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [friendly, setFriendly] = React.useState(false);
  const [ac, setAc] = React.useState("");
  const [hpMax, setHpMax] = React.useState("");
  const [hpCur, setHpCur] = React.useState("");
  const [baseMonster, setBaseMonster] = React.useState<MonsterDetail | null>(null);
  const [attackOverrides, setAttackOverrides] = React.useState<Record<string, AttackOverride>>({});

  const combatant = state.combatants.find((entry) => entry.id === props.drawer.combatantId);
  const campaignRuleset = state.campaigns?.find((campaign) => campaign.id === state.selectedCampaignId)?.ruleset;
  const isWorld = combatant?.baseType === "world";

  // What the boxes were filled with, so a save can tell which of them the DM changed.
  const form = { label, description, friendly, ac, hpMax, hpCur, attackOverrides };
  const loaded = React.useRef<typeof form | null>(null);
  useFillOnce(props.drawer, combatant, (c) => {
    const next: typeof form = {
      label: String(c.label),
      description: c.description ?? "",
      friendly: Boolean(c.friendly),
      ac: c.ac != null ? String(c.ac) : "",
      hpMax: c.hpMax != null ? String(c.hpMax) : "",
      hpCur: c.hpCurrent != null ? String(c.hpCurrent) : "",
      attackOverrides: (c.attackOverrides as Record<string, AttackOverride>) ?? {},
    };
    loaded.current = next;
    setLabel(next.label);
    setDescription(next.description);
    setFriendly(next.friendly);
    setAc(next.ac);
    setHpMax(next.hpMax);
    setHpCur(next.hpCur);
    setAttackOverrides(next.attackOverrides);

    if (c.baseType === "monster" && c.baseId) {
      api<MonsterDetail>(monsterPath(c.baseId, c.baseRuleset ?? campaignRuleset))
        .then((m) => setBaseMonster(m))
        .catch(() => setBaseMonster(null));
    } else {
      setBaseMonster(null);
    }
  });

  const submit = async () => {
    const d = props.drawer;
    const { ac: nextAc, hpMax: nextHpMax, hpCur: nextHpCur, ...rest } = changedFields(loaded.current, form);
    const patch = {
      ...rest,
      // An emptied number box means "leave it as it is".
      ...(nextAc ? { ac: Number(nextAc) } : {}),
      ...(nextHpMax ? { hpMax: Number(nextHpMax) } : {}),
      ...(nextHpCur ? { hpCurrent: Number(nextHpCur) } : {}),
    };
    if (Object.keys(patch).length > 0) await putEncounterCombatant(d.encounterId, d.combatantId, patch);
    props.close();
  };

  return {
    body: (
      <div style={{ display: "grid", gap: 10 }}>
        <div>
          <div style={{ color: theme.colors.muted, marginBottom: 8 }}>{translateUi("Label (instance only)")}</div>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>

        {isWorld ? (
          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Description or reminder")}</div>
            <TextArea value={description} onChange={(event) => setDescription(event.target.value)} rows={8} />
          </div>
        ) : <><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("AC")}</div>
            <Input value={ac} onChange={(e) => setAc(e.target.value)} placeholder="10" />
          </div>
          <div>
            <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Max HP")}</div>
            <Input value={hpMax} onChange={(e) => setHpMax(e.target.value)} placeholder="10" />
          </div>
        </div>

        <div>
          <div style={{ color: theme.colors.muted, marginBottom: 6 }}>{translateUi("Current HP")}</div>
          <Input value={hpCur} onChange={(e) => setHpCur(e.target.value)} placeholder="10" />
        </div>

        <label style={{ color: theme.colors.text, display: "flex", gap: 10, alignItems: "center" }}>
          <input type="checkbox" checked={friendly} onChange={(e) => setFriendly(e.target.checked)} />
          {translateUi("Friendly")}
        </label>

        </>}

        {baseMonster ? (
  <>
    <MonsterActions
      monster={baseMonster}
      attackOverrides={attackOverrides}
      onChangeAttack={(name, patch) =>
        setAttackOverrides((prev) => ({
          ...prev,
          [name]: { ...(prev[name] ?? {}), ...patch }
        }))
      }
    />
  </>
) : null}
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
