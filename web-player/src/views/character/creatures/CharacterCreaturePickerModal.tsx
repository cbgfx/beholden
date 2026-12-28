import { scaledCompanionStats, scaledCompanionStatblock, type CreatureOwnerStats } from "./CharacterCreatureStats";
import { useUiMessages, useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { averageHpFromFormula } from "@beholden/shared/domain/monsters";
import { useEffect, useState } from "react";
import { monsterRowPath } from "@beholden/shared/domain/compendium/monsterPath";
import { api } from "@/services/api";
import { C, withAlpha } from "@/lib/theme";
import { MonsterStatblock } from "@beholden/shared/views/statblock/MonsterStatblock";
import type { CharacterCreature } from "@/views/character/CharacterSheetTypes";
import { cancelBtnStyle, inventoryPickerColumnStyle, inventoryPickerListStyle } from "@/views/character/CharacterViewParts";
import { inputStyle } from "@/views/character/inventory/CharacterInventoryPanelHelpers";
import { ItemListRow } from "@beholden/shared/ui";
import { Button } from "@/ui/Button";

type CompendiumMonsterRow = {
  id: string;
  ruleset?: "5e" | "5.5e";
  name: string;
  cr?: string | number | null;
  type?: string | null;
  environment?: string | null;
  size?: string | null;
};

function uid(prefix = "creature"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `${prefix}_${crypto.randomUUID()}`;
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function parseLeadingNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string") {
    const match = value.match(/-?\d+/);
    if (match) return Number(match[0]);
  }
  if (value && typeof value === "object") {
    const candidate = value as Record<string, unknown>;
    return parseLeadingNumber(
      candidate.value ?? candidate.average
        ?? averageHpFromFormula(typeof candidate.formula === "string" ? candidate.formula : null)
        ?? candidate.ac ?? candidate.hp,
    );
  }
  return null;
}

export function CharacterCreaturePickerModal(props: {
  isOpen: boolean;
  ownerStats: CreatureOwnerStats;
  accentColor: string;
  onClose: () => void;
  onAdd: (creature: CharacterCreature) => void;
}) {
  const translateMessage = useUiMessages("playerUi");
  const translateUi = useUiTranslation("playerUi");
  const [rows, setRows] = useState<CompendiumMonsterRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, any>>({});
  const [detailBusy, setDetailBusy] = useState(false);

  useEffect(() => {
    if (!props.isOpen) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBusy(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          q: query,
          limit: query.trim().length >= 2 ? "220" : "120",
          sort: "az",
          fields: "id,ruleset,name,cr,type,environment",
        });
        const data = await api<CompendiumMonsterRow[]>(`/api/compendium/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setRows(Array.isArray(data) ? data : []);
      } catch (e: any) {
        if (controller.signal.aborted) return;
        setRows([]);
        setError(e?.message ?? translateMessage("Failed to load monsters."));
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [props.isOpen, query, translateMessage]);

  useEffect(() => {
    if (!props.isOpen) {
      setQuery("");
      setSelectedPath(null);
      setDetail(null);
      setDetailCache({});
      setDetailBusy(false);
      setRows([]);
    }
  }, [props.isOpen]);

  useEffect(() => {
    if (!props.isOpen || !selectedPath) {
      setDetail(null);
      setDetailBusy(false);
      return;
    }
    const cached = detailCache[selectedPath];
    if (cached) {
      setDetail(cached);
      setDetailBusy(false);
      return;
    }
    let alive = true;
    setDetail(null);
    setDetailBusy(true);
    api<any>(selectedPath)
      .then((data) => {
        if (!alive) return;
        setDetail(data);
        setDetailCache((prev) => ({ ...prev, [selectedPath]: data }));
      })
      .catch(() => { if (alive) setDetail(null); })
      .finally(() => { if (alive) setDetailBusy(false); });
    return () => { alive = false; };
  }, [props.isOpen, selectedPath, detailCache]);

  const filteredRows = rows;

  const selectedRow = rows.find((row) => monsterRowPath(row) === selectedPath) ?? null;

  if (!props.isOpen) return null;

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(4, 8, 18, 0.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}
    >
      <div style={{ width: "min(1100px, 100%)", height: "min(720px, calc(100vh - 40px))", background: C.chrome, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-panel)", boxShadow: "0 30px 80px rgba(0,0,0,0.45)", display: "grid", gridTemplateColumns: "minmax(320px, 380px) minmax(0, 1fr)", gap: 12, padding: 12, overflow: "hidden" }}>
        <div style={inventoryPickerColumnStyle}>
          <div style={{ fontSize: "var(--fs-small)", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: C.colorGold }}>
            {translateUi("Add Creature")}
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={translateUi("Search monsters...")}
            style={{ ...inputStyle, flex: "0 0 auto", width: "100%" }}
          />
          <div style={{ fontSize: "var(--fs-small)", color: C.muted }}>
            {busy ? translateUi("Loading...") : error ? error : translateUi("{{value1}} creature{{value2}}", { value1: filteredRows.length, value2: filteredRows.length === 1 ? "" : "s" })}
          </div>
          <div style={inventoryPickerListStyle}>
            {!busy && error ? <div style={{ padding: 12, color: C.red }}>{error}</div> : null}
            {!busy && !error && filteredRows.length === 0 ? <div style={{ padding: 12, color: C.muted }}>{translateUi("No creatures found.")}</div> : null}
            {filteredRows.map((row) => (
              <ItemListRow
                key={monsterRowPath(row)}
                name={row.name}
                subtitle={[row.size, row.type, row.cr != null ? `CR ${row.cr}` : null].filter(Boolean).join(" • ") || null}
                active={monsterRowPath(row) === selectedPath}
                onClick={() => setSelectedPath(monsterRowPath(row))}
                textColor={C.text}
                mutedColor={C.muted}
                borderColor={C.panelBorder}
                activeBackground={withAlpha(props.accentColor, 0.15)}
              />
            ))}
          </div>
        </div>

        <div style={inventoryPickerColumnStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ fontSize: "var(--fs-medium)", fontWeight: 800, color: C.text }}>
              {selectedRow?.name ?? "Select a creature"}
            </div>
            <div style={{ flex: 1 }} />
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                if (!selectedRow) return;
                const scaled = scaledCompanionStats(selectedRow.id, props.ownerStats);
                const ac = scaled?.ac ?? Math.max(1, parseLeadingNumber(detail?.ac) ?? 10);
                const hpMax = scaled?.hpMax ?? Math.max(1, parseLeadingNumber(detail?.hp) ?? 1);
                props.onAdd({
                  id: uid(),
                  monsterId: selectedRow.id,
                  ...(selectedRow.ruleset ? { monsterRuleset: selectedRow.ruleset } : {}),
                  name: selectedRow.name,
                  friendly: true,
                  statMode: scaled ? "owner" : undefined,
                  hpMax,
                  hpCurrent: hpMax,
                  ac,
                  hpDetails: null,
                  acDetails: null,
                  label: null,
                  notes: null,
                });
              }}
              disabled={!selectedRow || detailBusy || !detail || detail.id !== selectedRow.id}
            >
              {translateUi("Add")}
            </Button>
            <button type="button" onClick={props.onClose} style={cancelBtnStyle}>{translateUi("Close")}</button>
          </div>

          {detailBusy ? (
            <div style={{ color: C.muted }}>{translateUi("Loading creature details...")}</div>
          ) : detail ? (
            <MonsterStatblock monster={scaledCompanionStatblock(detail, selectedRow?.id, props.ownerStats)} />
          ) : (
            <div style={{ color: C.muted, lineHeight: 1.5 }}>
              {translateUi("Pick a monster on the left to preview its stat block before adding it to the character.")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
