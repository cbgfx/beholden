import { settingDateText } from "@beholden/shared/domain/settingDate";
import { ReferencedMarkdown as MarkdownRichText } from "@beholden/shared/ui/ReferencedMarkdown";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ItemFormModal, type ItemForEdit } from "@beholden/shared/views/item-editor/ItemFormModal";
import { itemToForm } from "@beholden/shared/views/item-editor/ItemFormModel";
import { useNavigate } from "react-router-dom";
import { api } from "@/services/api";
import {
  createBinderEvent, createBinderItem, deleteBinderEvent, deleteBinderItem,
  fetchBinderEvents, fetchBinderItems, fetchBinderRecordOptions, updateBinderEvent,
  updateBinderItem, type BinderAssociation, type BinderEvent, type BinderItem,
  type BinderRecordOption,
} from "@/services/binderLoreApi";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { theme, withAlpha } from "@/theme/theme";
import { WysiwygNoteEditor } from "@beholden/shared/ui";
import { SearchableSelect } from "@/components/SearchableSelect";
import { BacklinksPanel } from "./BacklinksPanel";
import { useValidMentionIds } from "./useValidMentionIds";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { BinderCompactCard } from "@beholden/shared/ui/BinderCompactCard";

type CampaignOption = { id: string; name: string };
type CompendiumOption = { id: string; itemId: string; ruleset: "5e" | "5.5e"; name: string };

const compendiumOptionId = (itemId: string, ruleset: string) => `${ruleset}:${itemId}`;

function Field(props: { label: string; children: React.ReactNode }) {
  const compact = useIsNarrow("(max-width: 760px)");
  return <label style={{ display: "grid", gridTemplateColumns: compact ? "minmax(0,1fr)" : "145px minmax(0,1fr)", gap: 12, alignItems: "center" }}>
    <span style={{ color: theme.colors.muted, fontWeight: 750 }}>{props.label}</span>{props.children}
  </label>;
}

function Select(props: { value: string; onChange: (value: string) => void; options: Array<{ id: string; name: string; icon?: string | null }>; none?: string; onQueryChange?: (query: string) => void }) {
  return <SearchableSelect value={props.value} onChange={props.onChange} options={props.options} onQueryChange={props.onQueryChange} noneLabel={props.none} placeholder={props.none} />;
}

function MultiRecords(props: {
  options: BinderRecordOption[]; value: BinderAssociation[]; onChange: (value: BinderAssociation[]) => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const [selected, setSelected] = useState("");
  const available = props.options.filter((option) => !props.value.some((row) => row.id === option.id));
  return <div style={{ display: "grid", gap: 7 }}>
    <div style={{ display: "flex", gap: 7 }}>
      <div style={{ flex: "1 1 auto" }}>
        <Select value={selected} onChange={setSelected} options={available.map((row) => ({ id: row.id, name: `${row.name} · ${row.type}`, icon: row.icon }))} />
      </div>
      <Button variant="ghost" disabled={!selected} onClick={() => {
        const option = props.options.find((row) => row.id === selected);
        if (option) props.onChange([...props.value, { id: option.id, name: option.name, type: option.type, role: null, description: null }]);
        setSelected("");
      }}>{translateUi("Add")}</Button>
    </div>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {props.value.map((row) => <span key={row.id} style={{ display: "inline-flex", gap: 7, alignItems: "center", padding: "4px 8px", borderRadius: 7, border: `1px solid ${theme.colors.panelBorder}`, background: "rgba(255,255,255,.055)" }}>
        {row.name ?? props.options.find((option) => option.id === row.id)?.name ?? row.id}
        <button type="button" onClick={() => props.onChange(props.value.filter((item) => item.id !== row.id))} style={{ border: 0, background: "transparent", color: theme.colors.colorPinkRed, cursor: "pointer" }}>×</button>
      </span>)}
    </div>
  </div>;
}

function Drawer(props: { title: string; onClose: () => void; children: React.ReactNode }) {
  const translateUi = useUiTranslation("dmUi");
  return <div style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,.68)" }} onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
    <aside style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: "min(720px, 95vw)", boxSizing: "border-box", overflowY: "auto", padding: 22, background: "#0d1729", borderLeft: `1px solid ${theme.colors.panelBorder}`, boxShadow: "-18px 0 50px rgba(0,0,0,.45)" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 22 }}>
        <h2 style={{ margin: 0 }}>{props.title}</h2><Button variant="ghost" onClick={props.onClose}>{translateUi("Close")}</Button>
      </header>
      {props.children}
    </aside>
  </div>;
}

export function ItemEditor(props: {
  binderId: string; item?: BinderItem; records: BinderRecordOption[]; compendium: CompendiumOption[];
  onSaved: () => Promise<void>; onClose: () => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const [name, setName] = useState(props.item?.name ?? "");
  const [description, setDescription] = useState(props.item?.description ?? "");
  const [dmNotes, setDmNotes] = useState(props.item?.dm_notes ?? "");
  const [compendiumSelection, setCompendiumSelection] = useState(
    props.item?.compendium_item_id && props.item.compendium_item_ruleset
      ? compendiumOptionId(props.item.compendium_item_id, props.item.compendium_item_ruleset)
      : "",
  );
  const [holderMortalId, setHolderMortalId] = useState(props.item?.holder_mortal_id ?? "");
  const [locationRecordId, setLocationRecordId] = useState(props.item?.location_record_id ?? "");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const savedId = useRef(props.item?.id);
  const committed = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ mode: "create" | "update"; entry: Record<string, unknown> } | null>(null);
  const [compendiumEditor, setCompendiumEditor] = useState<{ mode: "create" | "update"; item: ItemForEdit | null } | null>(null);
  const [savedOption, setSavedOption] = useState<CompendiumOption | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOptions, setSearchOptions] = useState<CompendiumOption[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error) return;
    errorRef.current?.focus({ preventScroll: true });
    errorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [error]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchError(null);
      void api<Array<{ id: string; ruleset: "5e" | "5.5e"; name: string }>>(`/api/compendium/items?compact=true&limit=250&q=${encodeURIComponent(searchQuery.trim())}`, { signal: controller.signal })
        .then((rows) => {
          if (controller.signal.aborted || !Array.isArray(rows)) return;
          setSearchOptions((previous) => [...new Map([...previous, ...rows.map((row) => ({ id: compendiumOptionId(row.id, row.ruleset), itemId: row.id, ruleset: row.ruleset, name: `${row.name} (${row.ruleset})` }))].map((row) => [row.id, row])).values()]);
        })
        .catch((reason) => { if (!controller.signal.aborted) setSearchError(reason instanceof Error ? reason.message : String(reason)); });
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [searchQuery]);
  const options = [...new Map([...props.compendium, ...searchOptions].map((row) => [row.id, row])).values()];
  if (props.item?.compendium_item_id && props.item.compendium_item_ruleset) {
    const id = compendiumOptionId(props.item.compendium_item_id, props.item.compendium_item_ruleset);
    if (!options.some((option) => option.id === id)) options.push({ id, itemId: props.item.compendium_item_id, ruleset: props.item.compendium_item_ruleset, name: props.item.compendium_item_name ?? props.item.compendium_item_id });
  }
  if (savedOption && !options.some((option) => option.id === savedOption.id)) options.push(savedOption);
  if (draft?.mode === "create") options.push({ id: "pending", itemId: "", ruleset: draft.entry.ruleset as "5e" | "5.5e", name: `${String(draft.entry.name)} (${translateUi("New")})` });
  const selectedCompendium = options.find((option) => option.id === compendiumSelection);
  const close = async () => {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try {
      if (committed.current) await props.onSaved();
      props.onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { busy.current = false; setSaving(false); }
  };
  async function openCompendium(mode: "create" | "update") {
    if (busy.current) return;
    busy.current = true; setSaving(true); setError(null);
    try {
      const item = selectedCompendium?.itemId
        ? await api<ItemForEdit>(`/api/compendium/items/${encodeURIComponent(selectedCompendium.itemId)}?view=grand&ruleset=${encodeURIComponent(selectedCompendium.ruleset)}`)
        : null;
      setCompendiumEditor({ mode, item });
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { busy.current = false; setSaving(false); }
  }
  const mortals = props.records.filter((row) => row.type === "mortal");
  const places = props.records.filter((row) => ["continent", "country", "location", "poi"].includes(row.type));
  const mentions = props.records.map((row) => ({ id: row.id, label: row.name, href: row.route, type: row.type }));
  if (compendiumEditor) return <ItemFormModal
    item={compendiumEditor.mode === "update" ? compendiumEditor.item : null} request={api} createOnly={compendiumEditor.mode === "create"}
    initialValues={draft?.mode === compendiumEditor.mode
      ? itemToForm({ ...draft.entry, id: "draft" } as ItemForEdit)
      : compendiumEditor.mode === "create" && compendiumEditor.item
        ? { ...itemToForm(compendiumEditor.item), ...(name.trim() ? { name } : {}), ...(description.trim() ? { description } : {}) }
        : { name, description, source: compendiumEditor.item?.source ?? "Homebrew" }}
    submitLabel="Use these details"
    onClose={() => setCompendiumEditor(null)} onSaved={() => {}}
    onSubmit={async (entry) => {
      setDraft({ mode: compendiumEditor.mode, entry: compendiumEditor.mode === "create" ? { ...compendiumEditor.item, ...entry } : entry });
      if (compendiumEditor.mode === "create") setCompendiumSelection("pending");
      setCompendiumEditor(null);
    }}
  />;
  return <Drawer title={props.item ? translateUi("Edit Item") : translateUi("New Item")} onClose={close}>
    <div style={{ display: "grid", gap: 14 }}>
      {error ? <div ref={errorRef} tabIndex={-1} role="alert" style={{ color: theme.colors.colorPinkRed }}>{error}</div> : null}
      <Field label={translateUi("Name")}><Input autoFocus value={name} onChange={(event) => setName(event.target.value)} /></Field>
      <Field label={translateUi("Compendium item")}><Select value={compendiumSelection} onChange={(value) => { setCompendiumSelection(value); setDraft(null); }} options={options} onQueryChange={setSearchQuery} /></Field>
      {searchError ? <div role="alert">{searchError}</div> : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {draft ? <Button variant="ghost" disabled={saving} onClick={() => void openCompendium(draft.mode)}>{translateUi("Edit compendium details")}</Button> : null}
        <Button variant="ghost" disabled={saving || (!name.trim() && !selectedCompendium?.itemId)} onClick={() => void openCompendium("create")}>{translateUi(selectedCompendium?.itemId ? "Duplicate Item" : "Add to compendium")}</Button>
        {selectedCompendium?.itemId ? <Button variant="ghost" disabled={saving} onClick={() => void openCompendium("update")}>{translateUi("Update compendium entry")}</Button> : null}
      </div>
      {draft ? <div role="status">{translateUi("Compendium changes will be saved with this Binder item.")}</div> : null}
      <Field label={translateUi("Current holder")}><Select value={holderMortalId} onChange={setHolderMortalId} options={mortals} /></Field>
      <Field label={translateUi("Location")}><Select value={locationRecordId} onChange={setLocationRecordId} options={places} /></Field>
      <div><strong>{translateUi("Description")}</strong><WysiwygNoteEditor value={description} onChange={setDescription} mentions={mentions} minHeight={180} theme={{ radius: theme.radius.control, panelBorder: theme.colors.panelBorder, inputBg: theme.colors.inputBg, text: theme.colors.text }} /></div>
      <div><strong>{translateUi("DM Notes")}</strong><WysiwygNoteEditor value={dmNotes} onChange={setDmNotes} mentions={mentions} minHeight={130} theme={{ radius: theme.radius.control, panelBorder: theme.colors.panelBorder, inputBg: theme.colors.inputBg, text: theme.colors.text }} /></div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button variant="ghost" onClick={close} disabled={saving}>{translateUi("Cancel")}</Button>
        <Button disabled={saving || !name.trim()} onClick={async () => {
          if (busy.current) return;
          busy.current = true; setSaving(true); setError(null);
          try {
            const input = { name, description: description || null, dmNotes: dmNotes || null, compendiumItemId: selectedCompendium?.itemId || null, compendiumItemRuleset: selectedCompendium?.itemId ? selectedCompendium.ruleset : null, holderMortalId: holderMortalId || null, locationRecordId: locationRecordId || null, ...(draft ? { compendiumDraft: draft } : {}) };
            const result = savedId.current ? await updateBinderItem(props.binderId, savedId.current, input) : await createBinderItem(props.binderId, input);
            savedId.current = result.id;
            committed.current = true;
            setDraft(null);
            if (result.compendium_item_id && result.compendium_item_ruleset) {
              const id = compendiumOptionId(result.compendium_item_id, result.compendium_item_ruleset);
              setSavedOption({ id, itemId: result.compendium_item_id, ruleset: result.compendium_item_ruleset, name: result.compendium_item_name ?? result.compendium_item_id });
              setCompendiumSelection(id);
            }
            await props.onSaved(); props.onClose();
          } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
          finally { busy.current = false; setSaving(false); }
        }}>{translateUi("Save Item")}</Button>
      </div>
    </div>
  </Drawer>;
}

function EventEditor(props: {
  binderId: string; event?: BinderEvent; records: BinderRecordOption[]; campaigns: CampaignOption[];
  onSaved: () => Promise<void>; onClose: () => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const [title, setTitle] = useState(props.event?.title ?? "");
  const [description, setDescription] = useState(props.event?.description ?? "");
  const [dateText, setDateText] = useState(props.event?.dateText ?? "");
  const [endDateText, setEndDateText] = useState(props.event?.endDateText ?? "");
  const [tags, setTags] = useState(props.event?.tags.map((tag) => tag.name).join(", ") ?? "");
  const [records, setRecords] = useState<BinderAssociation[]>(props.event?.records ?? []);
  const [campaigns, setCampaigns] = useState<BinderAssociation[]>(props.event?.campaigns ?? []);
  const [saving, setSaving] = useState(false);
  const campaignRecords = props.campaigns.map((row) => ({ id: row.id, binderId: props.binderId, type: "campaign", name: row.name, route: "", icon: null }));
  const mentions = props.records.map((row) => ({ id: row.id, label: row.name, href: row.route, type: row.type }));
  return <Drawer title={props.event ? translateUi("Edit Event") : translateUi("New Event")} onClose={props.onClose}>
    <div style={{ display: "grid", gap: 14 }}>
      <Field label={translateUi("Title")}><Input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
      <Field label={translateUi("Date")}><Input value={dateText} onChange={(event) => setDateText(event.target.value)} placeholder={translateUi("None")} /></Field>
      <Field label={translateUi("End date")}><Input value={endDateText} onChange={(event) => setEndDateText(event.target.value)} placeholder={translateUi("None")} /></Field>
      <Field label={translateUi("Tags")}><Input value={tags} onChange={(event) => setTags(event.target.value)} placeholder={translateUi("War, politics, prophecy")} /></Field>
      <Field label={translateUi("Related records")}><MultiRecords options={props.records.filter((row) => row.id !== props.event?.id)} value={records} onChange={setRecords} /></Field>
      <Field label={translateUi("Campaigns")}><MultiRecords options={campaignRecords} value={campaigns} onChange={setCampaigns} /></Field>
      <div><strong>{translateUi("Description")}</strong><WysiwygNoteEditor value={description} onChange={setDescription} mentions={mentions} minHeight={260} theme={{ radius: theme.radius.control, panelBorder: theme.colors.panelBorder, inputBg: theme.colors.inputBg, text: theme.colors.text }} /></div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><Button variant="ghost" onClick={props.onClose}>{translateUi("Cancel")}</Button>
        <Button disabled={saving || !title.trim()} onClick={async () => {
          setSaving(true);
          try {
            const number = (value: string) => /^-?\d+$/.test(value.trim()) ? Number(value) : null;
            const input = { title, description: description || null, dateText: dateText || null, dateSort: number(dateText), endDateText: endDateText || null, endDateSort: number(endDateText), tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean), records, campaigns };
            if (props.event) await updateBinderEvent(props.binderId, props.event.id, input); else await createBinderEvent(props.binderId, input);
            await props.onSaved(); props.onClose();
          } finally { setSaving(false); }
        }}>{translateUi("Save Event")}</Button>
      </div>
    </div>
  </Drawer>;
}

export function BinderLoreWorkspace(props: {
  binderId: string; type: "items" | "events"; recordId?: string; accent: string; canEdit: boolean;
  campaigns: CampaignOption[]; onRecordsChanged: () => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const navigate = useNavigate();
  const compact = useIsNarrow("(max-width: 1100px)");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [items, setItems] = useState<BinderItem[]>([]);
  const [events, setEvents] = useState<BinderEvent[]>([]);
  const [records, setRecords] = useState<BinderRecordOption[]>([]);
  const [compendium, setCompendium] = useState<CompendiumOption[]>([]);
  const [editor, setEditor] = useState<"new" | "edit" | null>(null);
  const [timelineQuery, setTimelineQuery] = useState("");
  const [timelineRecordId, setTimelineRecordId] = useState("");
  const [timelineTag, setTimelineTag] = useState("");
  const [timelineCampaignId, setTimelineCampaignId] = useState("");
  const [timelinePlaceId, setTimelinePlaceId] = useState("");
  const reload = useCallback(async () => {
    const [recordRows, loreRows] = await Promise.all([
      fetchBinderRecordOptions(props.binderId),
      props.type === "items" ? fetchBinderItems(props.binderId) : fetchBinderEvents(props.binderId),
    ]);
    setRecords(recordRows);
    if (props.type === "items") setItems(loreRows as BinderItem[]); else setEvents(loreRows as BinderEvent[]);
  }, [props.binderId, props.type]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    if (props.type !== "items") return;
    void api<unknown>("/api/compendium/items?compact=true&limit=250").then((raw) => {
      const rows = Array.isArray(raw) ? raw : (raw as { items?: unknown[] }).items ?? [];
      const catalog = (rows as Array<{ id: string; ruleset: "5e" | "5.5e"; name: string }>).map(({ id, ruleset, name }) => ({
        id: compendiumOptionId(id, ruleset), itemId: id, ruleset, name: `${name} (${ruleset})`,
      }));
      for (const item of items) {
        if (!item.compendium_item_id || !item.compendium_item_ruleset) continue;
        const id = compendiumOptionId(item.compendium_item_id, item.compendium_item_ruleset);
        if (!catalog.some((option) => option.id === id)) catalog.push({ id, itemId: item.compendium_item_id, ruleset: item.compendium_item_ruleset, name: `${item.compendium_item_name ?? item.name} (${item.compendium_item_ruleset})` });
      }
      setCompendium(catalog);
    });
  }, [props.type, items]);
  const selected = props.type === "items"
    ? items.find((row) => row.id === props.recordId)
    : events.find((row) => row.id === props.recordId);
  const validMentionIds = useValidMentionIds(props.binderId, selected?.description);
  const list = props.type === "items" ? items : events;
  const timelineEvents = events.filter((event) => {
    const query = timelineQuery.trim().toLocaleLowerCase();
    const textMatch = !query || event.title.toLocaleLowerCase().includes(query)
      || (event.description ?? "").toLocaleLowerCase().includes(query)
      || event.records.some((record) => (record.name ?? "").toLocaleLowerCase().includes(query));
    return textMatch
      && (!timelineRecordId || event.records.some((record) => record.id === timelineRecordId))
      && (!timelineTag || event.tags.some((tag) => tag.id === timelineTag))
      && (!timelineCampaignId || event.campaigns.some((campaign) => campaign.id === timelineCampaignId))
      && (!timelinePlaceId || event.records.some((record) => record.id === timelinePlaceId));
  });
  const timelineTags = Array.from(new Map(events.flatMap((event) => event.tags).map((tag) => [tag.id, tag])).values());
  const places = records.filter((record) => ["continent", "country", "location", "poi"].includes(record.type));
  const singular = props.type === "items" ? "Item" : "Event";
  const columns = props.type === "items" ? "2fr 1.2fr 1fr 1fr" : "2fr .8fr 1.4fr 1fr";
  const headers = props.type === "items" ? ["Name", "Compendium", "Holder", "Location"] : ["Title", "Date", "Related records", "Campaigns"];

  if (selected) {
    return <div style={{ display: "grid", gap: 15 }}>
      <button type="button" onClick={() => navigate(`/binder/${props.binderId}/${props.type}`)} style={{ width: "fit-content", border: 0, background: "transparent", color: theme.colors.muted, cursor: "pointer" }}>{translateUi("← All")} {props.type}</button>
      <article style={{ border: `1px solid ${theme.colors.panelBorder}`, borderTop: `4px solid ${props.accent}`, borderRadius: theme.radius.panel, background: theme.colors.panelBg, padding: 22, display: "grid", gap: 18 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start", ...(compact ? { flexWrap: "wrap", gap: 10, overflowWrap: "anywhere" } : {}) }}><h2 style={{ margin: 0, fontSize: "var(--fs-hero)", minWidth: 0 }}>{"name" in selected ? selected.name : selected.title}</h2>
          {props.canEdit ? <div style={{ display: "flex", gap: 8 }}><Button onClick={() => setEditor("edit")}>{translateUi("Edit")}</Button><Button variant="danger" onClick={async () => {
            if (props.type === "items") await deleteBinderItem(props.binderId, selected.id); else await deleteBinderEvent(props.binderId, selected.id);
            navigate(`/binder/${props.binderId}/${props.type}`); await reload(); await props.onRecordsChanged();
          }}>{translateUi("Delete")}</Button></div> : null}</header>
        {"description" in selected && selected.description ? <MarkdownRichText sourceField="description" text={selected.description} validMentionIds={validMentionIds} binderId={props.binderId} /> : null}
        {"dm_notes" in selected && selected.dm_notes ? <section><strong>{translateUi("DM Notes")}</strong><MarkdownRichText sourceField="dm_notes" text={selected.dm_notes} binderId={props.binderId} /></section> : null}
        <BacklinksPanel binderId={props.binderId} recordId={selected.id} />
      </article>
      {editor ? props.type === "items"
        ? <ItemEditor binderId={props.binderId} item={selected as BinderItem} records={records} compendium={compendium} onSaved={async () => { await reload(); await props.onRecordsChanged(); }} onClose={() => setEditor(null)} />
        : <EventEditor binderId={props.binderId} event={selected as BinderEvent} records={records} campaigns={props.campaigns} onSaved={async () => { await reload(); await props.onRecordsChanged(); }} onClose={() => setEditor(null)} /> : null}
    </div>;
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap" }}>
        {props.type === "events" ? (
          <div style={{ display: "flex", gap: 8, flex: 1, flexWrap: "wrap" }}>
            <Input
              value={timelineQuery}
              onChange={(event) => setTimelineQuery(event.target.value)}
              placeholder={translateUi("Filter timeline…")}
              style={{ maxWidth: compact ? "100%" : 300 }}
            />
            {compact ? <Button variant="ghost" aria-expanded={filtersOpen} style={{ minHeight: 44 }} onClick={() => setFiltersOpen((open) => !open)}>{filtersOpen ? translateUi("Hide filters") : translateUi("Filters")}</Button> : null}
            <div hidden={compact && !filtersOpen} style={{ display: compact && !filtersOpen ? "none" : "contents" }}>
            <SearchableSelect value={timelineRecordId} onChange={setTimelineRecordId} options={records} placeholder={translateUi("All related records")} />
            <SearchableSelect value={timelineTag} onChange={setTimelineTag} options={timelineTags} placeholder={translateUi("All tags")} />
            <SearchableSelect
              value={timelineCampaignId}
              onChange={setTimelineCampaignId}
              options={props.campaigns}
              placeholder={translateUi("All Campaigns")}
            />
            <SearchableSelect value={timelinePlaceId} onChange={setTimelinePlaceId} options={places} placeholder={translateUi("All places")} />
            </div>
          </div>
        ) : (
          <span />
        )}
        {props.canEdit ? (
          <Button onClick={() => setEditor("new")}>
            {translateUi("+ New")} {singular}
          </Button>
        ) : null}
      </div>
      {props.type === "events" ? (
        <div style={{ display: "grid", gap: 0, minWidth: 0, borderLeft: `2px solid ${withAlpha(props.accent, 0.45)}`, marginLeft: compact ? 0 : 72 }}>
          {timelineEvents.map((event) => (
            <button
              key={event.id}
              type="button"
              onClick={() => navigate(`/binder/${props.binderId}/events/${event.id}`)}
              style={{
                position: "relative",
                display: "grid",
                gridTemplateColumns: compact ? "minmax(0,1fr)" : "110px minmax(0,1fr)",
                overflowWrap: "anywhere",
                minWidth: 0,
                gap: 14,
                margin: "0 0 12px 20px",
                padding: 14,
                border: `1px solid ${theme.colors.panelBorder}`,
                borderRadius: theme.radius.panel,
                background: theme.colors.panelBg,
                color: theme.colors.text,
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  position: "absolute",
                  left: -27,
                  top: 20,
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  background: props.accent,
                  boxShadow: `0 0 0 4px ${theme.colors.panelBg}`,
                }}
              />
              <strong style={{ color: event.dateSort === null ? theme.colors.muted : props.accent }}>
                {settingDateText(event.dateText) ?? "Undated"}
                {event.endDateText ? ` – ${event.endDateText}` : ""}
              </strong>
              <span>
                <strong style={{ fontSize: "var(--fs-title)" }}>{event.title}</strong>
                <span style={{ display: "block", marginTop: 5, color: theme.colors.muted }}>
                  {event.records.map((record) => record.name).join(", ") || "No related records"}
                </span>
              </span>
            </button>
          ))}
          {!timelineEvents.length ? <div style={{ padding: 35, color: theme.colors.muted }}>{translateUi("No matching events.")}</div> : null}
        </div>
      ) : (
        <div style={{ border: `1px solid ${theme.colors.panelBorder}`, borderRadius: theme.radius.panel, overflow: "hidden" }}>
          {!compact && <div
            style={{
              display: "grid",
              gridTemplateColumns: columns,
              gap: 10,
              padding: "8px 12px",
              background: withAlpha(props.accent, 0.08),
              borderBottom: `1px solid ${theme.colors.panelBorder}`,
              fontSize: "var(--fs-small)",
            }}
          >
            {headers.map((header) => (
              <strong key={header}>{header}</strong>
            ))}
          </div>}
          {list.map((row) => {
            const item = row as BinderItem;
            const event = row as BinderEvent;
            const cells =
              props.type === "items"
                ? [item.name, item.compendium_item_name ?? "None", item.holder_name ?? "None", item.location_name ?? "None"]
                : [
                    event.title,
                    settingDateText(event.dateText) ?? "None",
                    event.records.map((entry) => entry.name).join(", ") || "None",
                    event.campaigns.map((entry) => entry.name).join(", ") || "None",
                  ];
            if (compact) return <BinderCompactCard theme={theme.colors} key={row.id} title={cells[0]} onOpen={() => navigate(`/binder/${props.binderId}/${props.type}/${row.id}`)}>
              {cells.slice(1).map((cell, index) => <span key={index} style={{ display: "block" }}>{translateUi(headers[index + 1]!)}: {cell}</span>)}
            </BinderCompactCard>;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => navigate(`/binder/${props.binderId}/${props.type}/${row.id}`)}
                style={{
                  width: "100%",
                  display: "grid",
                  gridTemplateColumns: columns,
                  gap: 10,
                  padding: "7px 12px",
                  border: 0,
                  borderTop: `1px solid ${theme.colors.panelBorder}`,
                  background: "transparent",
                  color: theme.colors.text,
                  textAlign: "left",
                  cursor: "pointer",
                  fontSize: "var(--fs-small)",
                }}
              >
                {cells.map((cell, index) => (
                  <span key={index} style={{ color: index ? theme.colors.muted : theme.colors.text, fontWeight: index ? 500 : 750 }}>
                    {cell}
                  </span>
                ))}
              </button>
            );
          })}
          {!list.length ? (
            <div style={{ padding: 40, textAlign: "center", color: theme.colors.muted }}>
              {translateUi("No")} {props.type} {translateUi("yet.")}
            </div>
          ) : null}
        </div>
      )}
      {editor ? (
        props.type === "items" ? (
          <ItemEditor
            binderId={props.binderId}
            records={records}
            compendium={compendium}
            onSaved={async () => {
              await reload();
              await props.onRecordsChanged();
            }}
            onClose={() => setEditor(null)}
          />
        ) : (
          <EventEditor
            binderId={props.binderId}
            records={records}
            campaigns={props.campaigns}
            onSaved={async () => {
              await reload();
              await props.onRecordsChanged();
            }}
            onClose={() => setEditor(null)}
          />
        )
      ) : null}
    </div>
  );
}
