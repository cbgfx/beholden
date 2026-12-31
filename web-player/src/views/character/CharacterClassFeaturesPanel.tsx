import React from "react";
import { canRemoveSheetFeat, featOrigins, type FeatSource } from "@beholden/shared/domain/featOrigins";
import { EmptyState } from "@beholden/shared/ui";
import { C, withAlpha } from "@/lib/theme";
import type { CharacterData, ClassFeatureEntry } from "@/views/character/CharacterSheetTypes";
import { CollapsiblePanel, ClassFeatureItem, PanelHeaderAddButton } from "@/views/character/CharacterViewParts";
import { PANEL_IDS } from "@/views/character/layout/panelRegistry";
import { useUiTranslation } from "@beholden/shared/i18n";

export function ClassFeaturesPanel(props: {
  accentColor: string;
  classFeaturesList: ClassFeatureEntry[];
  characterData?: CharacterData;
  classPresentation?: Array<{ classEntryId: string; className: string; classLevel: number; subclassName: string | null; hitDieSize: number | null }>;
  /** id->level map for chosenOptionals (Pact Boon, Fighting Style, ...) and invocation-granted
   * feats -- see characterData.acquisitionLevels. Keyed `optional:<name>` / `extraFeat:<featId>`. */
  acquisitionLevels?: Record<string, number | null>;
  expandedClassFeatureIds: string[];
  onToggleClassFeatureExpanded: (id: string) => void;
  onOpenFeatPicker?: () => void;
  onRemoveExtraFeat?: (featId: string) => Promise<void>;
}) {
  const {
    accentColor,
    classFeaturesList,
    characterData = {},
    classPresentation = [],
    acquisitionLevels = {},
    expandedClassFeatureIds,
    onToggleClassFeatureExpanded,
    onOpenFeatPicker,
    onRemoveExtraFeat,
  } = props;
  const t = useUiTranslation("playerUi");
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const sourceLabels: Record<FeatSource, string> = { sheet: t("Added on sheet"), "class-feature": t("Class feature"),
    invocation: t("Invocation"), legacy: t("Legacy — source unknown"), species: t("Species"), background: t("Background"), "level-up": t("Level-up feat") };

  const multiclass = classPresentation.length > 1;
  const classByEntryId = React.useMemo(
    () => new Map(classPresentation.map((entry) => [entry.classEntryId, entry])),
    [classPresentation],
  );
  const classOrder = React.useMemo(
    () => new Map(classPresentation.map((entry, index) => [entry.classEntryId, index])),
    [classPresentation],
  );
  const getClassEntryId = (value: string) => {
    const match = /^class:([^:]+):/.exec(value);
    return match?.[1] ?? null;
  };
  const groupedFeatures = React.useMemo(() => {
    const getGroup = (id: string): "class" | "race" | "background" | "feats" => {
      if (id.startsWith("class:") || id.startsWith("invocation:") || id.startsWith("metamagic:") || id.startsWith("maneuver:")) return "class";
      if (id.startsWith("race:") || id.startsWith("race-feat:")) return "race";
      if (id.startsWith("background:") || id.startsWith("background-feat:") || id.startsWith("bg-feat:")) return "background";
      return "feats";
    };
    const groups: Record<"class" | "race" | "background" | "feats", typeof classFeaturesList> = {
      class: [], race: [], background: [], feats: [],
    };
    for (const feature of classFeaturesList) groups[getGroup(feature.id)].push(feature);
    // Numbers count as numbers, so "Level 10: ..." comes after "Level 2: ...".
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
    const sort = (arr: typeof classFeaturesList) => arr.sort(byName);
    groups.class.sort((a, b) => {
      const aOrder = classOrder.get(getClassEntryId(a.id) ?? "") ?? Number.MAX_SAFE_INTEGER;
      const bOrder = classOrder.get(getClassEntryId(b.id) ?? "") ?? Number.MAX_SAFE_INTEGER;
      return aOrder - bOrder || byName(a, b);
    });
    return { class: groups.class, race: sort(groups.race), background: sort(groups.background), feats: sort(groups.feats) };
  }, [classFeaturesList, classOrder]);

  const totalFeatureCount = classFeaturesList.length;

  return (
    <CollapsiblePanel
      title={t("Features")}
      color={accentColor}
      storageKey={PANEL_IDS.playerFeatures}
      summary={t(totalFeatureCount === 1 ? "{{count}} feature" : "{{count}} features", { count: totalFeatureCount })}
      actions={onOpenFeatPicker ? (
        <PanelHeaderAddButton color={accentColor} onClick={onOpenFeatPicker} title={t("Add feat")} />
      ) : undefined}
    >
      {removeError && <p role="alert" style={{ color: C.red }}>{removeError}</p>}
      {totalFeatureCount > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(["class", "race", "background", "feats"] as const).map((group) => {
            const features = groupedFeatures[group];
            if (features.length === 0) return null;
            const label = group === "class" ? t("Class") : group === "race" ? t("Race") : group === "background" ? t("Background") : t("Feats");
            return (
              <div key={group}>
                <div style={{ fontSize: "var(--fs-tiny)", fontWeight: 700, color: C.muted, textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 5, opacity: 0.6 }}>{label}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  {features.map((feature, featureIndex) => {
                    const owner = group === "class" ? classByEntryId.get(getClassEntryId(feature.id) ?? "") : null;
                    const previousOwner = featureIndex > 0 ? classByEntryId.get(getClassEntryId(features[featureIndex - 1]!.id) ?? "") : null;
                    const showOwner = multiclass && owner && owner.classEntryId !== previousOwner?.classEntryId;
                    const extraFeatId = feature.id.startsWith("extra-feat:") ? feature.id.slice("extra-feat:".length) : null;
                    const featId = extraFeatId ?? /^(?:race-feat|bg-feat|class-feat):(.+)$/.exec(feature.id)?.[1]
                      ?? /^levelupfeat:\d+:(.+)$/.exec(feature.id)?.[1];
                    const sources = featId ? featOrigins(characterData, featId) : [];
                    const acquisitionLevel = extraFeatId != null
                      ? acquisitionLevels[`extraFeat:${extraFeatId}`]
                      : acquisitionLevels[`optional:${feature.name}`];
                    return (
                      <React.Fragment key={feature.id}>
                      {showOwner && <div style={{ color: accentColor, fontSize: "var(--fs-tiny)", fontWeight: 800, marginTop: featureIndex ? 5 : 0 }}>
                        {owner.className} {owner.classLevel}{owner.subclassName ? ` · ${owner.subclassName}` : ""}
                      </div>}
                      <div style={{ position: "relative" }}>
                        {sources.length > 0 && <div style={{ color: C.muted, fontSize: "var(--fs-tiny)", padding: "2px 8px" }}>
                          {[...new Set(sources.map((source) => {
                            const entry = classByEntryId.get(source.classEntryId ?? "");
                            return [sourceLabels[source.source], entry?.className,
                              source.classLevel != null ? `${t("Level")} ${source.classLevel}` : null].filter(Boolean).join(" · ");
                          }))].join("; ")}
                        </div>}
                        <ClassFeatureItem
                          feature={feature}
                          expanded={expandedClassFeatureIds.includes(feature.id)}
                          accentColor={accentColor}
                          onToggle={() => onToggleClassFeatureExpanded(feature.id)}
                          acquisitionLevel={acquisitionLevel}
                        />
                        {expandedClassFeatureIds.includes(feature.id) && feature.selections?.length ? <div style={{ padding: "4px 12px", color: C.text }}>{feature.selections.map((selection) => <div key={selection}>{selection}</div>)}</div> : null}
                        {extraFeatId && onRemoveExtraFeat && canRemoveSheetFeat(characterData, extraFeatId) && (
                          <button
                            type="button"
                            title={t("Remove feat")}
                            onClick={() => { setRemoveError(null); void onRemoveExtraFeat(extraFeatId).catch((error: unknown) => setRemoveError(error instanceof Error ? error.message : "Could not remove feat.")); }}
                            style={{ position: "absolute", top: 8, right: 10, border: "none", background: "transparent", cursor: "pointer", color: withAlpha(C.red, 0.6), fontSize: "var(--fs-body)", lineHeight: 1, padding: 0, fontWeight: 700 }}
                          >×</button>
                        )}
                      </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState textColor={C.muted}>{t("No features yet. Add feats with the + button above.")}</EmptyState>
      )}
    </CollapsiblePanel>
  );
}
