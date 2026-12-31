import { useUiMessages, useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { Select } from "@/ui/Select";
import { api, jsonInit } from "@/services/api";
import { monsterPath } from "@beholden/shared/domain/compendium/monsterPath";
import { theme } from "@/theme/theme";
import { useStore, type DrawerState } from "@/store";
import { useConfirm } from "@/confirm/ConfirmContext";
import type { DrawerContent } from "@/drawers/types";
import { changedFields, useFillOnce } from "@/drawers/useFillOnce";
import { MonsterPreview } from "@/drawers/drawers/combatant/MonsterPreview";

type INpcDrawerState = Exclude<Extract<DrawerState, { type: "editINpc"; inpcId: string }>, null>;

export function INpcDrawer(props: {
  drawer: INpcDrawerState;
  close: () => void;
  refreshCampaign: (cid: string) => Promise<void>;
}): DrawerContent {
  const translateMessage = useUiMessages("dmUi");
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const confirm = useConfirm();
  const inpc = React.useMemo(() => state.inpcs.find((i) => i.id === props.drawer.inpcId) ?? null, [state.inpcs, props.drawer.inpcId]);

  const [name, setName] = React.useState("");
  const [friendly, setFriendly] = React.useState<"true" | "false">("true");
  const [hpMax, setHpMax] = React.useState("10");
  const [hpCurrent, setHpCurrent] = React.useState("10");
  const [hpDetails, setHpDetails] = React.useState("");
  const [ac, setAc] = React.useState("10");
  const [acDetails, setAcDetails] = React.useState("");
  const [baseMonster, setBaseMonster] = React.useState<any | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // What the boxes were filled with, so a save can tell which of them the DM changed.
  const form = { name, friendly, hpMax, hpCurrent, hpDetails, ac, acDetails };
  const loaded = React.useRef<typeof form | null>(null);
  useFillOnce(props.drawer, inpc, (entry) => {
    const next: typeof form = {
      name: entry.name ?? "",
      friendly: entry.friendly ? "true" : "false",
      hpMax: String(entry.hpMax ?? 10),
      hpCurrent: String(entry.hpCurrent ?? entry.hpMax ?? 10),
      hpDetails: String(entry.hpDetails ?? ""),
      ac: String(entry.ac ?? 10),
      acDetails: String(entry.acDetails ?? ""),
    };
    loaded.current = next;
    setName(next.name);
    setFriendly(next.friendly);
    setHpMax(next.hpMax);
    setHpCurrent(next.hpCurrent);
    setHpDetails(next.hpDetails);
    setAc(next.ac);
    setAcDetails(next.acDetails);

    if (entry.monsterId) {
      // NPCs don't record which edition their monster came from, so ask for the campaign's.
      const edition = state.campaigns.find((campaign) => campaign.id === entry.campaignId)?.ruleset;
      api<any>(monsterPath(entry.monsterId, edition))
        .then((m) => setBaseMonster(m))
        .catch(() => setBaseMonster(null));
    } else {
      setBaseMonster(null);
    }
  });

  const submit = async () => {
    if (!inpc) return;
    const changed = changedFields(loaded.current, form);
    if (Object.keys(changed).length === 0) { props.close(); return; }
    setSaving(true);
    setError(null);
    try {
      await api(
        `/api/inpcs/${inpc.id}`,
        jsonInit("PUT", {
          expectedUpdatedAt: Number(inpc.updatedAt ?? 0),
          ...(changed.name !== undefined ? { name: changed.name.trim() || inpc.name } : {}),
          ...(changed.friendly !== undefined ? { friendly: changed.friendly === "true" } : {}),
          ...(changed.hpMax !== undefined ? { hpMax: Number(changed.hpMax) || 1 } : {}),
          ...(changed.hpCurrent !== undefined ? { hpCurrent: Math.max(0, Number(changed.hpCurrent) || 0) } : {}),
          ...(changed.hpDetails !== undefined ? { hpDetails: changed.hpDetails.trim() || null } : {}),
          ...(changed.ac !== undefined ? { ac: changed.ac.trim() && Number.isFinite(Number(changed.ac)) ? Number(changed.ac) : 10 } : {}),
          ...(changed.acDetails !== undefined ? { acDetails: changed.acDetails.trim() || null } : {}),
        })
      );
      props.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translateMessage("Could not save this Important NPC."));
    } finally {
      setSaving(false);
    }
  };

  const deleteINpc = React.useCallback(async () => {
    if (!inpc) return;
    if (
      !(await confirm({
        title: translateUi("Delete iNPC"),
        message: translateMessage("Delete this iNPC? This cannot be undone."),
        intent: "danger"
      }))
    )
      return;
    setSaving(true);
    setError(null);
    try {
      await api(`/api/inpcs/${inpc.id}`, { method: "DELETE" });
      props.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translateMessage("Could not delete this Important NPC."));
    } finally {
      setSaving(false);
    }
  }, [confirm, inpc, props, translateMessage, translateUi]);

  return {
    body: !inpc ? (
      <div style={{ color: "var(--muted)" }}>{translateUi("iNPC not found.")}</div>
    ) : (
      <div style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ fontWeight: 800 }}>{translateUi("Name")}</div>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={translateUi("iNPC name")} />
        </div>

        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ fontWeight: 800 }}>{translateUi("Friendly")}</div>
          <Select value={friendly} onChange={(e) => setFriendly(e.target.value as any)}>
            <option value="true">{translateUi("Friendly")}</option>
            <option value="false">{translateUi("Hostile")}</option>
          </Select>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ fontWeight: 800 }}>{translateUi("HP Max")}</div>
            <Input value={hpMax} onChange={(e) => setHpMax(e.target.value)} inputMode="numeric" />
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ fontWeight: 800 }}>{translateUi("HP Current")}</div>
            <Input value={hpCurrent} onChange={(e) => setHpCurrent(e.target.value)} inputMode="numeric" />
          </div>
        </div>
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ fontWeight: 800 }}>{translateUi("HP Details")}</div>
          <Input value={hpDetails} onChange={(e) => setHpDetails(e.target.value)} placeholder="(25d8+25)" />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ fontWeight: 800 }}>{translateUi("AC")}</div>
            <Input value={ac} onChange={(e) => setAc(e.target.value)} inputMode="numeric" />
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ fontWeight: 800 }}>{translateUi("AC Details")}</div>
            <Input value={acDetails} onChange={(e) => setAcDetails(e.target.value)} placeholder={translateUi("(natural armor)")} />
          </div>
        </div>

        {/* Read-only monster stat block (attacks/actions/etc.) */}
        {baseMonster ? (
          <div style={{ marginTop: 6 }}>
            <div style={{ color: theme.colors.muted, marginBottom: 8, fontWeight: 800 }}>{translateUi("Monster Details")}</div>
            <MonsterPreview monster={baseMonster} />
          </div>
        ) : null}
        {error ? <div role="alert" style={{ color: theme.colors.red }}>{error}</div> : null}
      </div>
    ),
    footer: (
      <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <Button variant="danger" onClick={deleteINpc} disabled={!inpc || saving}>
            {translateUi("Delete")}
          </Button>
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={props.close} disabled={saving}>
            {translateUi("Cancel")}
          </Button>
          <Button onClick={submit} disabled={!inpc || saving}>
            {saving ? translateUi("Saving…") : translateUi("Save")}
          </Button>
        </div>
      </div>
    )
  };
}
