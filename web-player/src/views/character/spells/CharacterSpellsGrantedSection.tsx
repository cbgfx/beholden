import { SectionTitle } from "@/ui/SectionTitle";
import { compactSpellComponents } from "@beholden/shared/domain";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { C } from "@/lib/theme";
import { IconButton } from "@/ui/IconButton";
import type { GrantedSpellCast, ResourceCounter } from "@/views/character/CharacterSheetTypes";
import {
  type FetchedSpellDetail,
} from "@/views/character/spells/CharacterSpellShared";

export type GrantedSpellEntry = Omit<GrantedSpellCast, "spellId"> & {
  spellId: string | null;
  searchName: string;
  key: string;
  grantKey: string;
};

function formatResourceResetLabel(reset: ResourceCounter["reset"]): string {
  if (reset === "S") return "Short Rest";
  if (reset === "SL") return "Short or Long Rest";
  return "Long Rest";
}

type GrantOptionsProps = {
  entries: GrantedSpellEntry[];
  resources: ResourceCounter[];
  onResourceChange?: (key: string, delta: number) => Promise<void> | void;
};

export function SpellGrantOptions({ entries, resources, onResourceChange }: GrantOptionsProps) {
  const t = useUiTranslation("playerUi");
  return entries.map((entry, index) => {
    const resource = entry.resourceKey ? resources.find((item) => item.key === entry.resourceKey) : null;
    return (
      <div key={`${entry.grantKey}:${index}`} style={{
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
        gap: "4px 12px", marginTop: 6, fontSize: "var(--fs-tiny)", color: C.muted,
        padding: "5px 8px", background: C.chrome, borderRadius: "var(--radius-ctrl)",
      }}>
        <div style={{ flex: "1 1 160px", minWidth: 0 }}>
          <div style={{ color: C.text, fontWeight: 700 }}>{entry.sourceName}</div>
          {entry.note && <div>{entry.note}</div>}
        </div>
        {entry.mode === "at_will" ? <span>{t("At Will")}</span> : resource && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void onResourceChange?.(resource.key, -1)}
              disabled={!onResourceChange || resource.current <= 0}
              aria-label={t("Spend a free cast")}
            >
              -
            </IconButton>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontWeight: 800, fontSize: "var(--fs-small)", color: C.text }}>{resource.current}/{resource.max}</div>
              <div style={{ fontSize: "var(--fs-tiny)" }}>{t(formatResourceResetLabel(resource.reset))}</div>
            </div>
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => void onResourceChange?.(resource.key, 1)}
              disabled={!onResourceChange || resource.current >= resource.max}
              aria-label={t("Restore a free cast")}
            >
              +
            </IconButton>
          </div>
        )}
      </div>
    );
  });
}

export function CharacterSpellsGrantedSection({
  groups,
  details,
  resources,
  accentColor,
  collapsed,
  onToggleCollapse,
  onSelectSpell,
  onResourceChange,
}: {
  groups: GrantedSpellEntry[][];
  details: Record<string, FetchedSpellDetail>;
  resources: ResourceCounter[];
  accentColor: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectSpell: (detail: FetchedSpellDetail, source: string) => void;
  onResourceChange?: (key: string, delta: number) => Promise<void> | void;
}) {
  const translateUi = useUiTranslation("playerUi");
  if (groups.length === 0) return null;
  return (
    <div style={{ marginBottom: 18 }}>
      <SectionTitle color={accentColor} collapsed={collapsed} onToggle={onToggleCollapse} fontSize="var(--fs-small)">
        <button type="button" aria-expanded={!collapsed}
          style={{ color: "inherit", background: "none", border: 0, padding: 0, font: "inherit", textTransform: "inherit", letterSpacing: "inherit", cursor: "pointer" }}>
          {translateUi("Granted Spells")}
        </button>
      </SectionTitle>
      {!collapsed && groups.map((grants) => {
        const [entry] = grants;
        const detail = details[entry.key];
        const components = compactSpellComponents(detail?.components, detail?.costlyMaterial);
        return (
          <div
            key={entry.key}
            className="character-hover-row"
            style={{
              margin: "0 -8px",
              padding: "8px",
              borderBottom: "1px solid rgba(255,255,255,0.04)",
              cursor: detail ? "pointer" : "default",
            }}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              if (detail) onSelectSpell(detail, entry.sourceName);
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "var(--fs-subtitle)", color: C.text }}>{detail?.name ?? entry.searchName}</div>
            {components && <div style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{components}</div>}
            <SpellGrantOptions entries={grants} resources={resources} onResourceChange={onResourceChange} />
          </div>
        );
      })}
    </div>
  );
}
