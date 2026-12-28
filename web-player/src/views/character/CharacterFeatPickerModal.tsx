import { useEffect, useMemo, useRef, useState } from "react";
import { FormattedText } from "@beholden/shared/ui";
import { api } from "@/services/api";
import { C } from "@/lib/theme";
import { useUiTranslation } from "@beholden/shared/i18n";
import {
  ABILITY_LABELS,
  getExtraFeatAbilityChoiceSpec,
  isValidExtraFeatAbilityChoice,
} from "@/domain/character/extraFeatAbilityScores";
import { selectableFeats } from "@/domain/character/featCatalog";
import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import { inputStyle } from "@/views/character/inventory/CharacterInventoryPanelHelpers";
import { cancelBtnStyle } from "@/views/character/CharacterViewParts";
import { Button } from "@/ui/Button";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";

type FeatRow = { id: string; name: string; aliasOf?: string | null };
type FeatDetail = { id: string; name: string; text?: string | null };

function choiceInstruction(t: (key: string, options?: Record<string, unknown>) => string, spec: NonNullable<ReturnType<typeof getExtraFeatAbilityChoiceSpec>>): string {
  if (spec.effects.length === 1) {
    const effect = spec.effects[0];
    return t(effect.choiceCount === 1 ? "Choose {{count}} ability (+{{amount}} each)." : "Choose {{count}} abilities (+{{amount}} each).", { count: effect.choiceCount, amount: effect.amount });
  }
  return spec.effects
    .map((effect) => t(effect.choiceCount === 1 ? "{{count}} ability at +{{amount}}" : "{{count}} abilities at +{{amount}}", { count: effect.choiceCount, amount: effect.amount }))
    .join(t(" or "));
}

export function CharacterFeatPickerModal(props: {
  isOpen: boolean;
  ruleset: "5e" | "5.5e";
  accentColor: string;
  currentFeatIds: string[];
  existingFeatureNames: string[];
  onClose: () => void;
  onAdd: (feat: FeatRow, abilityChoices: string[]) => Promise<void> | void;
}) {
  const { isOpen, onClose } = props;
  const t = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const [showDetails, setShowDetails] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [allFeats, setAllFeats] = useState<FeatRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<FeatDetail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [selectedAbilities, setSelectedAbilities] = useState<AbilKey[]>([]);
  const detailCache = useRef<Record<string, FeatDetail>>({});

  useEffect(() => {
    setShowDetails(false);
    setAllFeats([]);
    setSelectedId(null);
    setSelectedDetail(null);
    detailCache.current = {};
  }, [props.ruleset]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!props.isOpen || allFeats.length > 0) return;
    const controller = new AbortController();
    setBusy(true);
    api<FeatRow[]>(`/api/compendium/feats?fields=id,name,aliasOf&ruleset=${encodeURIComponent(props.ruleset)}`, { signal: controller.signal })
      .then((rows) => { if (!controller.signal.aborted) setAllFeats(selectableFeats(rows ?? []).sort((a, b) => a.name.localeCompare(b.name))); })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [allFeats.length, props.isOpen, props.ruleset]);

  useEffect(() => {
    if (!props.isOpen) {
      setShowDetails(false);
      setQuery("");
      setSelectedId(null);
      setSelectedDetail(null);
      setSelectedAbilities([]);
    }
  }, [props.isOpen]);

  useEffect(() => {
    let alive = true;
    setSelectedAbilities([]);
    if (!selectedId) {
      setSelectedDetail(null);
      return () => { alive = false; };
    }
    const cached = detailCache.current[selectedId];
    if (cached) {
      setSelectedDetail(cached);
      return () => { alive = false; };
    }
    setSelectedDetail(null);
    setDetailBusy(true);
    api<{ rows: Array<{ id: string; feat: FeatDetail | null }> }>("/api/compendium/feats/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [selectedId], ruleset: props.ruleset }),
    })
      .then((payload) => {
        if (!alive) return;
        const feat = payload.rows?.[0]?.feat ?? null;
        if (feat) detailCache.current[selectedId] = feat;
        setSelectedDetail(feat);
      })
      .catch(() => {
        if (alive) setSelectedDetail(null);
      })
      .finally(() => {
        if (alive) setDetailBusy(false);
      });
    return () => { alive = false; };
  }, [props.ruleset, selectedId]);

  const existingNamesLower = useMemo(
    () => new Set(props.existingFeatureNames.map((name) => name.toLowerCase().trim())),
    [props.existingFeatureNames],
  );
  const rows = useMemo(
    () => query
      ? allFeats.filter((feat) => feat.name.toLowerCase().includes(query.toLowerCase()))
      : allFeats,
    [allFeats, query],
  );
  const selectedFeat = selectedId ? allFeats.find((feat) => feat.id === selectedId) ?? null : null;
  const choiceSpec = useMemo(() => getExtraFeatAbilityChoiceSpec(selectedDetail), [selectedDetail]);
  const choicesValid = isValidExtraFeatAbilityChoice(choiceSpec, selectedAbilities);
  const canAdd = Boolean(selectedFeat && selectedDetail && !detailBusy && choicesValid);
  const maxChoices = choiceSpec ? Math.max(...choiceSpec.allowedCounts) : 0;

  if (!props.isOpen) return null;

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center" }}
      onClick={(event) => { if (event.target === event.currentTarget) props.onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="feat-picker-title"
        style={{ background: C.chrome, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-panel)", padding: phone ? 12 : 20, width: "min(860px, 96vw)", height: phone ? "calc(100dvh - 24px)" : undefined, maxHeight: phone ? "calc(100dvh - 24px)" : "86vh", display: "flex", flexDirection: "column", gap: 12 }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span id="feat-picker-title" style={{ fontWeight: 800, fontSize: "var(--fs-title)", color: C.text }}>{t("Add Feat")}</span>
          <button type="button" onClick={props.onClose} style={cancelBtnStyle}>{t("Close")}</button>
        </div>
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search feats...")}
          style={{ ...inputStyle, width: "100%", boxSizing: "border-box" as const }}
        />

        {phone && showDetails ? <Button variant="ghost" onClick={() => setShowDetails(false)}>{t("Back to list")}</Button> : null}
        <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0,1fr)" : "1fr 1.15fr", gap: 14, overflow: "hidden", flex: 1, minHeight: 0 }}>
          <div style={{ overflowY: "auto", display: phone && showDetails ? "none" : "flex", flexDirection: "column", gap: 3 }}>
            {busy ? (
              <div style={{ color: C.muted, padding: "8px 2px" }}>{t("Loading...")}</div>
            ) : rows.length === 0 ? (
              <div style={{ color: C.muted, padding: "8px 2px" }}>{t("No feats found.")}</div>
            ) : rows.map((feat) => {
              const already = props.currentFeatIds.includes(feat.id)
                || existingNamesLower.has(feat.name.toLowerCase().trim());
              const isSelected = selectedId === feat.id;
              return (
                <button
                  key={feat.id}
                  type="button"
                  onClick={() => { if (!already) { setSelectedId(feat.id); setShowDetails(true); } }}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    padding: "8px 12px", borderRadius: "var(--radius-ctrl)", cursor: already ? "default" : "pointer",
                    border: `1px solid ${isSelected ? props.accentColor + "66" : C.panelBorder}`,
                    background: isSelected ? `${props.accentColor}14` : "rgba(255,255,255,0.03)",
                    color: already ? C.muted : C.text, textAlign: "left",
                    fontWeight: isSelected ? 700 : already ? 400 : 500, fontSize: "var(--fs-body)",
                    opacity: already ? 0.4 : 1, width: "100%",
                  }}
                >
                  <span>{feat.name}</span>
                  {already && <span style={{ fontSize: "var(--fs-tiny)", color: C.muted }}>{t("Already have it")}</span>}
                </button>
              );
            })}
          </div>

          <div style={{ display: phone && !showDetails ? "none" : undefined, minWidth: 0, overflowWrap: phone ? "anywhere" : undefined, overflowY: "auto", padding: phone ? "4px 2px" : "4px 2px 4px 14px", borderLeft: phone ? undefined : "1px solid rgba(255,255,255,0.07)" }}>
            {detailBusy ? (
              <div style={{ color: C.muted, fontSize: "var(--fs-small)", padding: 4 }}>{t("Loading...")}</div>
            ) : selectedDetail ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontWeight: 800, fontSize: "var(--fs-subtitle)", color: props.accentColor }}>{selectedDetail.name}</div>

                {choiceSpec && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, borderRadius: "var(--radius-ctrl)", background: `${props.accentColor}10`, border: `1px solid ${props.accentColor}33` }}>
                    <div style={{ color: C.text, fontSize: "var(--fs-small)", fontWeight: 700 }}>
                      {choiceInstruction(t, choiceSpec)}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {choiceSpec.options.map((ability) => {
                        const active = selectedAbilities.includes(ability);
                        return (
                          <button
                            key={ability}
                            type="button"
                            onClick={() => {
                              setSelectedAbilities((current) => {
                                if (current.includes(ability)) return current.filter((entry) => entry !== ability);
                                if (maxChoices === 1) return [ability];
                                if (current.length >= maxChoices) return current;
                                return [...current, ability];
                              });
                            }}
                            style={{
                              padding: "6px 10px", borderRadius: "var(--radius-ctrl)", cursor: "pointer",
                              border: `1px solid ${active ? props.accentColor + "88" : C.panelBorder}`,
                              background: active ? `${props.accentColor}24` : "rgba(255,255,255,0.04)",
                              color: active ? props.accentColor : C.muted,
                              fontWeight: 700, fontSize: "var(--fs-small)",
                            }}
                          >
                            {ABILITY_LABELS[ability]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div style={{ fontSize: "var(--fs-small)", color: C.text, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                  {selectedDetail.text ? <FormattedText text={selectedDetail.text} /> : <span style={{ color: C.muted }}>{t("No description available.")}</span>}
                </div>

                <Button
                  type="button"
                  variant="primary"
                  disabled={!canAdd || saving}
                  onClick={async () => {
                    if (!selectedFeat || !canAdd) return;
                    setSaveError(null); setSaving(true);
                    try { await props.onAdd(selectedFeat, selectedAbilities); props.onClose(); }
                    catch (error) { setSaveError(error instanceof Error ? error.message : "Could not save feat."); }
                    finally { setSaving(false); }
                  }}
                >
                  {choiceSpec && !choicesValid ? t("Choose ability increase") : t("Add {{name}}", { name: selectedDetail.name })}
                </Button>
                {saveError && <p role="alert" style={{ color: C.red }}>{saveError}</p>}
              </div>
            ) : (
              <div style={{ color: C.muted, fontSize: "var(--fs-small)", lineHeight: 1.6, paddingTop: 4 }}>
                {t("Select a feat on the left to preview and add it.")}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
