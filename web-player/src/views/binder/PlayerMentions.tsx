import { useMemo, useState, type ReactNode } from "react";
import { settingAge } from "@beholden/shared/domain/settingDate";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { MentionSettingsContext, type MentionSettings } from "@beholden/shared/ui/mentionSettings";
import { MarkdownRichText } from "@beholden/shared/ui";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { RightDrawer } from "@/ui/RightDrawer";
import { StatusPill, versionedPortraitUrl } from "./PlayerBinderParts";
import type { PlayerBinder } from "./playerBinderTypes";

type OpenRecord = {
  name: string;
  imageUrl: string | null;
  imageUpdatedAt: number | null;
  facts: Array<[label: string, value: ReactNode]>;
  text: string | null;
};

/** One record out of what the server already lets this player see. Undefined for anything else. */
function findRecord(binder: PlayerBinder, id: string, t: (text: string) => string): OpenRecord | undefined {
  const mortal = binder.mortals.find((row) => row.id === id);
  if (mortal) return {
    name: mortal.name, imageUrl: mortal.imageUrl, imageUpdatedAt: mortal.imageUpdatedAt,
    facts: [
      [t("Position"), mortal.position], [t("Org"), mortal.organization], [t("Location"), mortal.location],
      [t("Ancestry"), mortal.species], [t("Age"), settingAge(mortal, binder.binder.currentDateSort)],
      [t("Status"), mortal.lifeStatus ? <StatusPill status={mortal.lifeStatus} /> : null],
    ],
    text: mortal.description || mortal.backstory,
  };
  const record = [...binder.deities, ...binder.places].find((row) => row.id === id);
  if (record) return {
    name: record.name, imageUrl: record.imageUrl, imageUpdatedAt: record.imageUpdatedAt,
    facts: [[t("Rank"), record.rank], [t("Domains"), record.domains?.join(", ")], [t("Parent"), record.parentName]],
    text: record.description,
  };
  const campaign = binder.campaigns.find((row) => row.id === id);
  return campaign && {
    name: campaign.name, imageUrl: null, imageUpdatedAt: null,
    facts: [[t("Current Date"), campaign.currentDate]], text: campaign.story,
  };
}

/**
 * Lets the mentions in `children` open their record in a panel over the page. The player stays where
 * they are: following a link out of a sheet in the middle of a fight would lose their place.
 */
export function PlayerMentions({ binder, children }: { binder: PlayerBinder | null; children: ReactNode }) {
  const t = useUiTranslation("playerUi");
  // The records opened one from another, so that Back steps through them.
  const [trail, setTrail] = useState<string[]>([]);
  const settings = useMemo<MentionSettings>(() => {
    const visible = new Set(binder ? [...binder.mortals, ...binder.deities, ...binder.places, ...binder.campaigns].map((row) => row.id) : []);
    return {
      ...(binder ? { binderId: binder.binder.id } : {}),
      reader: { canOpen: (id) => visible.has(id), open: (id) => setTrail((opened) => [...opened, id]) },
    };
  }, [binder]);
  const openId = trail.at(-1);
  const record = binder && openId ? findRecord(binder, openId, t) : undefined;

  return (
    <MentionSettingsContext.Provider value={settings}>
      {children}
      {record ? (
        // Above the sheet's own drawers, as a biography in one of them can hold mentions too.
        <RightDrawer key={openId} zIndex={1300} onClose={() => setTrail([])} title={
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {trail.length > 1 ? <Button variant="ghost" onClick={() => setTrail((opened) => opened.slice(0, -1))}>{"← "}{t("Back")}</Button> : null}
            <h2 style={{ margin: 0, fontSize: "var(--fs-title)", overflowWrap: "anywhere" }}>{record.name}</h2>
          </div>
        }>
          <div style={{ display: "grid", gap: 14, color: C.text }}>
            {record.imageUrl ? <img src={versionedPortraitUrl(record.imageUrl, record.imageUpdatedAt)} alt=""
              style={{ maxWidth: "100%", maxHeight: 320, borderRadius: "var(--radius-ctrl)", justifySelf: "start" }} /> : null}
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "6px 14px" }}>
              {record.facts.filter(([, value]) => value != null && value !== "").map(([label, value]) => (
                <div key={label} style={{ display: "contents" }}>
                  <dt style={{ color: C.muted, fontWeight: 700 }}>{label}</dt>
                  <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{value}</dd>
                </div>
              ))}
            </dl>
            <div style={{ lineHeight: 1.65, overflowWrap: "anywhere" }}>
              {record.text ? <MarkdownRichText text={record.text} /> : <span style={{ color: C.muted }}>{t("No description yet.")}</span>}
            </div>
          </div>
        </RightDrawer>
      ) : null}
    </MentionSettingsContext.Provider>
  );
}
