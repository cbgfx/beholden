import { useRefreshOnFocus } from "./useRefreshOnFocus";
import { SectionTitle } from "@/ui/SectionTitle";
import { SearchableSelect } from "@/components/SearchableSelect";

import { LocationMap } from "@beholden/shared/ui/LocationMap";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { BinderCompactCard } from "@beholden/shared/ui/BinderCompactCard";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { resolveAssetUrl } from "@/services/api";
import { IconPlus } from "@/icons";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { Select } from "@/ui/Select";
import { useConfirm } from "@/confirm/ConfirmContext";
import { theme, withAlpha } from "@/theme/theme";
import { BinderListEmpty, BinderListError, BinderListHeader, BinderListLoading, BinderRecordThumbnail, compareValues, useBinderListSort } from "@/components/BinderListTable";
import {
  deleteBinderReference,
  DEITY_RANK_COLORS,
  DEITY_RANKS,
  fetchBinderReferences,
  updateBinderReference,
  uploadBinderReferenceImage,
  uploadLocationMap,
  removeLocationMap,
  type BinderReferenceInput,
  type BinderReferenceRecord,
  type BinderReferenceType,
} from "@/services/binderReferenceApi";
import { ReferenceRecordModal } from "@/views/BinderView/ReferenceRecordModal";
import { BinderRichTextField } from "./BinderRichTextField";
import { fetchBinderRecordOptions, syncBinderMentions, type BinderRecordOption } from "@/services/binderLoreApi";
import { EntityIcon, IconPicker, getDefaultEntityIcon, ICON_ENABLED_REFERENCE_TYPES } from "@/components/iconPicker";
import { BacklinksPanel } from "./BacklinksPanel";
import { binderMentionOptions } from "./binderMentionOptions";
import { useValidMentionIds } from "./useValidMentionIds";
import { useDebouncedEffect } from "@/hooks/useDebouncedEffect";
import { RelatedRecordsPanel } from "./RelatedRecordsPanel";
import { BinderRecordDetailShell } from "./BinderRecordDetailShell";
import { hasOwnVisibility } from "./referenceVisibility";
import { DeityDomainsSection } from "./DeityDomainsSection";
import { OrganizationLeaderSection } from "./OrganizationLeaderSection";
import { OrganizationMembersSection } from "./OrganizationMembersSection";

type ReferenceSortKey = "name" | "middle" | "usage";

const LABELS: Record<BinderReferenceType, { plural: string; singular: string; usage: string }> = {
  races: { plural: "Races", singular: "Race", usage: "Mortals" },
  positions: { plural: "Positions", singular: "Position", usage: "Memberships" },
  domains: { plural: "Domains", singular: "Domain", usage: "Deities" },
  organizations: { plural: "Organizations", singular: "Organization", usage: "Members" },
  deities: { plural: "Deities", singular: "Deity", usage: "Domains" },
  continents: { plural: "Continents", singular: "Continent", usage: "Countries" },
  countries: { plural: "Countries", singular: "Country", usage: "Locations" },
  locations: { plural: "Locations", singular: "Location", usage: "Related records" },
  "points-of-interest": { plural: "Points of Interest", singular: "Point of Interest", usage: "Related records" },
};

type ReferenceViewConfig = {
  isDeities: boolean;
  showDescription: boolean;
  showLeader: boolean;
  showIcon: boolean;
};

const REFERENCE_VIEW_CONFIG: Record<BinderReferenceType, ReferenceViewConfig> = Object.fromEntries(
  (Object.keys(LABELS) as BinderReferenceType[]).map((type) => [type, {
    isDeities: type === "deities",
    showDescription: type !== "races" && type !== "positions",
    showLeader: type === "organizations",
    showIcon: ICON_ENABLED_REFERENCE_TYPES.has(type),
  }]),
) as Record<BinderReferenceType, ReferenceViewConfig>;

export function ReferenceWorkspace(props: {
  binderId: string;
  type: BinderReferenceType;
  recordId?: string;
  accent: string;
  canEdit: boolean;
  onRecordsChanged: () => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const compact = useIsNarrow("(max-width: 1100px)");
  const labels = LABELS[props.type];
  const { isDeities, showDescription, showLeader, showIcon } = REFERENCE_VIEW_CONFIG[props.type];
  const showDescriptionColumn = showDescription && !isDeities && !showLeader && props.type !== "domains";
  const hasMiddleColumn = isDeities || showDescriptionColumn || showLeader;
  const gridTemplateColumns = hasMiddleColumn
    ? "minmax(200px, 320px) minmax(240px, 1fr) 160px"
    : "minmax(220px, 360px) minmax(100px, 1fr)";
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [records, setRecords] = useState<BinderReferenceRecord[]>([]);
  const [loreRecords, setLoreRecords] = useState<BinderRecordOption[]>([]);
  const [parentOptions, setParentOptions] = useState<Array<{ id: string; name: string; type: string; icon: string | null }>>([]);
  const storageKey = `binder:${props.binderId}:reference:${props.type}:query`;
  const [query, setQuery] = useState(() => localStorage.getItem(storageKey) ?? "");
  // The remembered search only filters the list. An open record must be found even when that search hides it.
  const search = props.recordId ? "" : query;
  const [loadedSearch, setLoadedSearch] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const { sortKey, sortDir, toggleSort } = useBinderListSort<ReferenceSortKey>("name");
  const rankOrder = useMemo(() => new Map(DEITY_RANKS.map((rank, index) => [rank, index])), []);
  useEffect(() => { localStorage.setItem(storageKey, query); }, [query, storageKey]);
  const sortedRecords = useMemo(() => {
    const sortValue = (record: BinderReferenceRecord): string | number | null => {
      if (sortKey === "name") return record.name;
      if (sortKey === "middle") {
        return isDeities ? (record.domains?.map((domain) => domain.name).join(", ") ?? null)
          : showDescriptionColumn ? record.description
          : showLeader ? (record.leader?.name ?? null)
          : null;
      }
      return isDeities ? (record.rank ? rankOrder.get(record.rank) ?? -1 : -1) : record.usageCount;
    };
    return [...records].sort((a, b) => compareValues(sortValue(a), sortValue(b), sortDir));
  }, [records, sortKey, sortDir, isDeities, showDescriptionColumn, showLeader, rankOrder]);
  const [inlineName, setInlineName] = useState("");
  const [inlineSaving, setInlineSaving] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const inlineSavePending = useRef(false);
  const portraitInputRef = useRef<HTMLInputElement>(null);
  const hasLoadedRef = useRef(false);
  const loadRevision = useRef(0);

  const reload = useCallback(async () => {
    const revision = ++loadRevision.current;
    if (!hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      const rows = await fetchBinderReferences(props.binderId, props.type, search);
      // A slower, older answer must not replace a newer one.
      if (revision !== loadRevision.current) return;
      setRecords(rows);
      setLoadedSearch(search);
      hasLoadedRef.current = true;
    } catch (cause) {
      if (revision !== loadRevision.current) return;
      setError(cause instanceof Error ? cause.message : `Unable to load ${labels.plural}.`);
    } finally {
      if (revision === loadRevision.current) setLoading(false);
    }
  }, [labels.plural, props.binderId, props.type, search]);

  useDebouncedEffect(reload, 180);

  useRefreshOnFocus(reload);

  useEffect(() => {
    void fetchBinderRecordOptions(props.binderId).then(setLoreRecords);
  }, [props.binderId, records.length]);

  useEffect(() => {
    const sourceTypes: BinderReferenceType[] = props.type === "countries"
      ? ["continents"]
      : props.type === "locations"
        ? ["countries"]
        : props.type === "points-of-interest"
          ? ["locations", "countries", "points-of-interest"]
          : [];
    if (!sourceTypes.length) {
      setParentOptions([]);
      return;
    }
    void Promise.all(sourceTypes.map(async (type) => {
      const values = await fetchBinderReferences(props.binderId, type);
      const recordType = type === "countries" ? "country" : type === "locations" ? "location" : type === "points-of-interest" ? "poi" : type.slice(0, -1);
      return values.map((record) => ({ id: record.id, name: record.name, type: recordType, icon: recordType === "poi" ? record.icon : null }));
    })).then((groups) => setParentOptions(groups.flat().filter((option) => option.id !== props.recordId)));
  }, [props.binderId, props.type, props.recordId, records.length]);

  const parentLabel = props.type === "countries"
    ? "Continent"
    : props.type === "locations"
      ? "Country"
      : props.type === "points-of-interest"
        ? "Parent"
        : undefined;

  const selected = props.recordId ? records.find((record) => record.id === props.recordId) : undefined;
  const isPlaceType = ["continents", "countries", "locations", "points-of-interest"].includes(props.type);
  const validMentionIds = useValidMentionIds(props.binderId, selected?.description, selected?.dmNotes);

  useEffect(() => {
    if (!selected) return;
    setInlineName(selected.name);
    setInlineError(null);
  }, [selected]);

  async function saveInline(changes: Partial<BinderReferenceInput>) {
    if (!selected || inlineSavePending.current) throw new Error(translateUi("A change is still being saved. Please try again."));
    const name = (changes.name ?? selected.name).trim();
    if (!name) {
      setInlineName(selected.name);
      return;
    }
    inlineSavePending.current = true;
    setInlineSaving(true);
    setInlineError(null);
    try {
      await updateBinderReference(props.binderId, props.type, selected.id, {
        name,
        description: changes.description !== undefined
          ? changes.description?.trim() || null
          : selected.description,
        ...(changes.parentId !== undefined ? { parentId: changes.parentId } : {}),
        ...(changes.icon !== undefined ? { icon: changes.icon } : {}),
        ...(changes.rank !== undefined ? { rank: changes.rank } : {}),
        ...(changes.dmNotes !== undefined ? { dmNotes: changes.dmNotes?.trim() || null } : {}),
        ...(changes.visibility !== undefined ? { visibility: changes.visibility } : {}),
      });
      if (changes.description !== undefined) {
        await syncBinderMentions(props.binderId, selected.id, "description", changes.description?.trim() || null);
      }
      if (changes.dmNotes !== undefined) {
        await syncBinderMentions(props.binderId, selected.id, "dm_notes", changes.dmNotes?.trim() || null);
      }
      await reload();
    } catch (cause) {
      setInlineError(cause instanceof Error ? cause.message : `Unable to save ${labels.singular}.`);
      throw cause;
    } finally {
      inlineSavePending.current = false;
      setInlineSaving(false);
    }
  }

  async function remove(record: BinderReferenceRecord) {
    const impact = record.usageCount
      ? ` ${record.usageCount} linked ${labels.usage.toLowerCase()} will be cleared.`
      : "";
    if (!(await confirm({
      title: `Delete ${labels.singular}`,
      message: `Delete “${record.name}”?${impact}`,
      confirmLabel: `Delete ${labels.singular}`,
      intent: "danger",
    }))) return;
    await deleteBinderReference(props.binderId, props.type, record.id);
    if (props.recordId === record.id) navigate(`/binder/${props.binderId}/${props.type}`);
    await reload();
    await props.onRecordsChanged();
  }

  if (props.recordId && !selected && error) return <BinderListError message={error} />;

  // Only the full list can tell that a record is missing.
  if (props.recordId && !loading && !selected && loadedSearch === search) {
    return (
      <div style={{ padding: 28, border: `1px solid ${theme.colors.panelBorder}`, borderRadius: theme.radius.panel, color: theme.colors.muted }}>
        {labels.singular} {translateUi("not found.")}
      </div>
    );
  }

  if (selected) {
    const mentions = binderMentionOptions(loreRecords, selected.id);
    return (
      <>
        <BinderRecordDetailShell
          onBack={() => navigate(`/binder/${props.binderId}/${isPlaceType ? "places" : props.type}`)}
          backLabel={isPlaceType ? "Places" : labels.plural}
          accent={props.accent}
          leading={
            props.type === "deities" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (props.canEdit) portraitInputRef.current?.click();
                  }}
                  title={props.canEdit ? translateUi("Change portrait") : undefined}
                  style={{
                    width: 72,
                    height: 72,
                    padding: 0,
                    border: `1px dashed ${theme.colors.panelBorder}`,
                    borderRadius: theme.radius.control,
                    overflow: "hidden",
                    background: withAlpha(props.accent, 0.1),
                    cursor: props.canEdit ? "pointer" : "default",
                    flex: "0 0 auto",
                  }}
                >
                  {selected.imageUrl ? (
                    <img
                      src={`${resolveAssetUrl(selected.imageUrl)}${selected.imageUpdatedAt ? `?v=${selected.imageUpdatedAt}` : ""}`}
                      alt={`${selected.name} portrait`}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : null}
                </button>
                <input
                  ref={portraitInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  onChange={async (event) => {
                    const image = event.target.files?.[0];
                    event.target.value = "";
                    if (!image) return;
                    await uploadBinderReferenceImage(props.binderId, "deities", selected.id, image);
                    await reload();
                  }}
                />
              </>
            ) : null
          }
          name={
            props.canEdit
              ? {
                  editable: true,
                  value: inlineName,
                  ariaLabel: `${labels.singular} name`,
                  disabled: inlineSaving,
                  onChange: setInlineName,
                  onCommit: () => {
                    if (inlineName.trim() !== selected.name) void saveInline({ name: inlineName }).catch(() => {});
                  },
                  onCancel: () => setInlineName(selected.name),
                }
              : { editable: false, value: selected.name }
          }
          canEdit={props.canEdit}
          recordLabel={labels.singular}
          visibilityPublic={selected.visibility === "public"}
          onVisibilityChange={hasOwnVisibility(props.type)
            ? () => void saveInline({ visibility: selected.visibility === "public" ? "dm" : "public" }).catch(() => {})
            : undefined}
          visibilityBusy={inlineSaving}
          onDelete={() => void remove(selected)}
        >
          {inlineError ? <div role="alert" style={{ color: theme.colors.red }}>{inlineError}</div> : null}
          {showIcon ? (
            props.canEdit ? (
              <IconPicker value={selected.icon} onChange={(icon) => void saveInline({ icon }).catch(() => {})} label={translateUi("Icon")} />
            ) : (
              <section>
                <SectionTitle>{translateUi("Icon")}</SectionTitle>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 7 }}>
                  <EntityIcon icon={selected.icon ?? getDefaultEntityIcon(props.type)} size={22} />
                </div>
              </section>
            )
          ) : null}
          {isDeities ? (
            <section>
              <SectionTitle>{translateUi("Rank")}</SectionTitle>
              {props.canEdit ? (
                <div style={{ marginTop: 7 }}><Select
                  aria-label={translateUi("Deity rank")}
                  value={selected.rank ?? ""}
                  disabled={inlineSaving}
                  onChange={(event) => void saveInline({ rank: event.target.value ? (event.target.value as typeof selected.rank) : null }).catch(() => {})}
                  style={{ width: "min(280px, 100%)" }}
                  triggerStyle={{ padding: "9px 11px", color: selected.rank ? DEITY_RANK_COLORS[selected.rank] : theme.colors.muted, fontWeight: 800 }}
                >
                  <option value="">{translateUi("None")}</option>
                  {DEITY_RANKS.map((rank) => (
                    <option key={rank} value={rank}>
                      {rank}
                    </option>
                  ))}
                </Select></div>
              ) : (
                <div style={{ marginTop: 7, fontWeight: 800, color: selected.rank ? DEITY_RANK_COLORS[selected.rank] : theme.colors.muted }}>
                  {selected.rank ?? "None"}
                </div>
              )}
            </section>
          ) : null}
          {props.type === "locations" && (props.canEdit || selected.mapUpdatedAt) ? <LocationMap
            key={selected.id}
            name={selected.name}
            endpoint={`/api/binders/${props.binderId}/locations/${selected.id}/map`}
            updatedAt={selected.mapUpdatedAt}
            onUpload={props.canEdit ? async (file) => { await uploadLocationMap(props.binderId, selected.id, file); await reload(); } : undefined}
            onRemove={props.canEdit ? async () => { await removeLocationMap(props.binderId, selected.id); await reload(); } : undefined}
          /> : null}
          {showDescription ? <BinderRichTextField key={selected.id + ":description"} binderId={props.binderId} sourceField="description" label={translateUi("Description")} value={selected.description} canEdit={props.canEdit} mentions={mentions} validMentionIds={validMentionIds} onSave={(value) => saveInline({ description: value })} /> : null}
          {isDeities || selected.dmNotes ? <BinderRichTextField key={selected.id + ":dmNotes"} binderId={props.binderId} sourceField="dm_notes" label={translateUi("DM Notes")} value={selected.dmNotes} canEdit={props.canEdit && isDeities} mentions={mentions} validMentionIds={validMentionIds} onSave={(value) => saveInline({ dmNotes: value })} /> : null}
          {parentLabel ? (
            <section>
              <label htmlFor="binder-reference-parent" style={{ color: theme.colors.muted, fontSize: "var(--fs-small)", fontWeight: 750, textTransform: "uppercase", letterSpacing: "0.06em" }}>{parentLabel}</label>
              <SearchableSelect id="binder-reference-parent" value={selected.parent?.id ?? ""} options={parentOptions} disabled={!props.canEdit || inlineSaving} onChange={(parentId) => void saveInline({ parentId: parentId || null }).catch(() => {})} />
            </section>
          ) : null}
          {showLeader ? (
            <OrganizationLeaderSection
              binderId={props.binderId}
              organizationId={selected.id}
              leader={selected.leader}
              options={loreRecords.filter((option) => option.type === "mortal")}
              canEdit={props.canEdit}
              onChanged={reload}
            />
          ) : null}
          {props.type === "organizations" ? (
            <OrganizationMembersSection binderId={props.binderId} organizationId={selected.id} count={selected.usageCount} />
          ) : props.type === "deities" ? (
            <DeityDomainsSection
              binderId={props.binderId}
              deityId={selected.id}
              domains={selected.domains ?? []}
              options={loreRecords.filter((option) => option.type === "domain")}
              accent={props.accent}
              canEdit={props.canEdit}
              onChanged={reload}
            />
          ) : null}
          <RelatedRecordsPanel binderId={props.binderId} recordId={selected.id} />
          <BacklinksPanel binderId={props.binderId} recordId={selected.id} />
        </BinderRecordDetailShell>

      </>
    );
  }

  return (
    <>
      <div style={{ display: "grid", gap: 13 }}>
        <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={translateUi("Search {{value1}}…", { value1: labels.plural.toLowerCase() })}
            style={{ width: compact ? "100%" : "min(360px, 100%)" }}
          />
          {props.canEdit ? (
            <Button onClick={() => setCreating(true)}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <IconPlus size={14} /> {translateUi("New")} {labels.singular}
              </span>
            </Button>
          ) : null}
        </div>

        <div className="dm-binder-table">
          {!compact && <BinderListHeader
            columns={[
              { key: "name", label: translateUi("Name"), sortable: true },
              ...(isDeities
                ? [{ key: "middle", label: translateUi("Domains"), sortable: true }]
                : showDescriptionColumn
                  ? [{ key: "middle", label: translateUi("Description"), sortable: true }]
                  : showLeader
                    ? [{ key: "middle", label: translateUi("Leader"), sortable: true }]
                    : []),
              { key: "usage", label: isDeities ? "Rank" : labels.usage, sortable: true },
            ]}
            gridTemplateColumns={gridTemplateColumns}
            minWidth={0}
            accent={props.accent}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={(key) => toggleSort(key as ReferenceSortKey)}
          />}
          {loading ? (
            <BinderListLoading />
          ) : error ? (
            <BinderListError message={error} />
          ) : sortedRecords.length ? (
            sortedRecords.map((record) => {
              const hovered = hoveredId === record.id;
              if (compact) return <BinderCompactCard theme={theme.colors} key={record.id} title={record.name}
                onOpen={() => navigate(`/binder/${props.binderId}/${props.type}/${record.id}`)}
                icon={isDeities ? <BinderRecordThumbnail imageUrl={record.imageUrl} imageUpdatedAt={record.imageUpdatedAt} accent={props.accent} /> : showIcon ? <EntityIcon icon={record.icon ?? getDefaultEntityIcon(props.type)} size={22} /> : undefined}
                badge={isDeities ? record.rank ?? translateUi("None") : `${translateUi(labels.usage)}: ${record.usageCount}`}>
                {isDeities ? record.domains?.map((domain) => domain.name).join(", ") || translateUi("None") : showDescriptionColumn ? record.description : showLeader ? record.leader?.name : null}
              </BinderCompactCard>;
              return (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => navigate(`/binder/${props.binderId}/${props.type}/${record.id}`)}
                  onMouseEnter={() => setHoveredId(record.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  style={{
                    width: "100%",
                    display: "grid",
                    gridTemplateColumns,
                    boxSizing: "border-box",
                    gap: 10,
                    padding: "7px 12px",
                    border: 0,
                    borderBottom: `1px solid ${theme.colors.panelBorder}`,
                    background: hovered ? withAlpha(props.accent, 0.08) : "transparent",
                    color: theme.colors.text,
                    cursor: "pointer",
                    textAlign: "left",
                    font: "inherit",
                    fontSize: "var(--fs-small)",
                    transition: "background 120ms ease",
                  }}
                >
                  <span style={{ fontWeight: 750, display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                    {isDeities ? (
                      <BinderRecordThumbnail imageUrl={record.imageUrl} imageUpdatedAt={record.imageUpdatedAt} accent={props.accent} />
                    ) : showIcon ? (
                      <EntityIcon icon={record.icon ?? getDefaultEntityIcon(props.type)} size={22} />
                    ) : null}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{record.name}</span>
                  </span>
                  {isDeities ? (
                    <span
                      title={record.domains?.map((domain) => domain.name).join(", ") || translateUi("None")}
                      style={{
                        color: record.domains?.length ? theme.colors.muted : "rgba(160,180,220,0.48)",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {record.domains?.map((domain) => domain.name).join(", ") || "None"}
                    </span>
                  ) : showDescriptionColumn ? (
                    <span
                      style={{
                        color: record.description ? theme.colors.muted : "rgba(160,180,220,0.48)",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {record.description ?? "None"}
                    </span>
                  ) : showLeader ? (
                    <span
                      style={{
                        color: record.leader ? theme.colors.muted : "rgba(160,180,220,0.48)",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {record.leader?.name ?? "None"}
                    </span>
                  ) : null}
                  {isDeities ? (
                    record.rank ? (
                      <span style={{ fontWeight: 800, color: DEITY_RANK_COLORS[record.rank] }}>{record.rank}</span>
                    ) : (
                      <span style={{ color: "rgba(160,180,220,0.48)" }}>{translateUi("None")}</span>
                    )
                  ) : (
                    <span style={{ color: theme.colors.muted }}>{record.usageCount}</span>
                  )}
                </button>
              );
            })
          ) : (
            <BinderListEmpty>
              {query
                ? translateUi("No {{value1}} match your search.", { value1: labels.plural.toLowerCase() })
                : translateUi("No {{value1}} yet.", { value1: labels.plural.toLowerCase() })}
            </BinderListEmpty>
          )}
        </div>
      </div>
      <ReferenceRecordModal
        isOpen={creating}
        singularLabel={labels.singular}
        binderId={props.binderId}
        type={props.type}
        accent={props.accent}
        showDescription={showDescription}
        showIcon={showIcon}
        showRank={isDeities}
        showDmNotes={isDeities}
        useDrawer={["continents", "countries", "locations", "points-of-interest"].includes(props.type)}
        parentLabel={parentLabel}
        parentOptions={parentOptions}
        onClose={() => setCreating(false)}
        onCreated={async () => { await reload(); await props.onRecordsChanged(); }}
      />
    </>
  );
}
