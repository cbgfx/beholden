import { useReferenceCreation } from "./useReferenceCreation";
import { hasOwnVisibility } from "./referenceVisibility";
import { fetchBinderRecordOptions } from "@/services/binderLoreApi";
import { MAP_MAX_BYTES } from "@beholden/shared/api/locationMaps";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useEffect, useState, useRef, type FormEvent } from "react";
import { Drawer } from "@/components/overlay/Drawer";
import { Modal } from "@/components/overlay/Modal";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { Select } from "@/ui/Select";
import { TextArea } from "@/ui/TextArea";
import { theme, withAlpha } from "@/theme/theme";
import { IconPicker } from "@/components/iconPicker";
import { SearchableSelect } from "@/components/SearchableSelect";
import {
  DEITY_RANK_COLORS,
  DEITY_RANKS,
  fetchBinderLeaderCharacterOptions,
  type BinderReferenceType,
  type DeityRank,
} from "@/services/binderReferenceApi";

const PARENT_TYPE_LABELS: Record<string, string> = {
  continent: "Continent",
  country: "Country",
  location: "Location",
  poi: "Point of Interest",
};

export function ReferenceRecordModal(props: {
  isOpen: boolean;
  singularLabel: string;
  binderId: string;
  type: BinderReferenceType;
  accent: string;
  showDescription: boolean;
  showIcon?: boolean;
  showRank?: boolean;
  showDmNotes?: boolean;
  useDrawer?: boolean;
  parentLabel?: string;
  parentOptions?: Array<{ id: string; name: string; type: string; icon?: string | null }>;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const translateUi = useUiTranslation("dmUi");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [dmNotes, setDmNotes] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [rank, setRank] = useState<DeityRank | null>(null);
  const [parentId, setParentId] = useState("");
  const [visibility, setVisibility] = useState<"dm" | "public">("dm");
  const [leaderId, setLeaderId] = useState("");
  const [domainIds, setDomainIds] = useState<string[]>([]);
  const [image, setImage] = useState<File | null>(null);
  const [map, setMap] = useState<File | null>(null);
  const [relationshipOptions, setRelationshipOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [optionsError, setOptionsError] = useState(false);
  const [optionsRetry, setOptionsRetry] = useState(0);
  const { create, mayHaveSaved } = useReferenceCreation(props.binderId, props.type, props.isOpen);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error && !saving) { errorRef.current?.focus(); errorRef.current?.scrollIntoView?.({ block: "nearest" }); }
  }, [error, saving]);

  useEffect(() => {
    if (!props.isOpen) return;
    setName("");
    setDescription("");
    setDmNotes("");
    setIcon(null);
    setRank(null);
    setParentId("");
    setVisibility(["continents", "countries", "locations"].includes(props.type) ? "public" : "dm"); setLeaderId(""); setDomainIds([]); setImage(null); setMap(null);
    setError(null);
  }, [props.isOpen, props.type]);

  useEffect(() => {
    setRelationshipOptions([]);
    setOptionsError(false);
    if (!props.isOpen || !["organizations", "deities"].includes(props.type)) return;
    let active = true;
    const options = props.type === "deities"
      ? fetchBinderRecordOptions(props.binderId, "", ["domain"])
      : Promise.all([
        fetchBinderRecordOptions(props.binderId, "", ["mortal"]),
        fetchBinderLeaderCharacterOptions(props.binderId),
      ]).then(([mortals, characters]) => [...mortals, ...characters.map((character) => ({ ...character, id: "character:" + character.id }))]);
    void options.then((rows) => { if (active) setRelationshipOptions(rows); })
      .catch(() => { if (active) setOptionsError(true); });
    return () => { active = false; };
  }, [props.isOpen, props.binderId, props.type, optionsRetry]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (map && map.size > MAP_MAX_BYTES) throw new Error("Choose a map smaller than 12 MB.");
      await create({
        name: name.trim(),
        visibility: hasOwnVisibility(props.type) ? visibility : undefined,
        leaderId: props.type === "organizations" ? leaderId || null : undefined,
        description: props.showDescription ? description.trim() || null : null,
        parentId: props.parentLabel ? parentId || null : undefined,
        icon: props.showIcon ? icon : undefined,
        rank: props.showRank ? rank : undefined,
        dmNotes: props.showDmNotes ? dmNotes.trim() || null : undefined,
      }, { domainIds, image, map });
      await props.onCreated();
      props.onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Unable to save ${props.singularLabel}.`);
    } finally {
      setSaving(false);
    }
  }

  const labelStyle: React.CSSProperties = {
    color: theme.colors.muted,
    fontSize: "var(--fs-small)",
    fontWeight: 750,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
  };

  const content = (
    <form onSubmit={(event) => void submit(event)} style={{ padding: 22 }}>
      <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "grid", gap: 17 }}>
      <div style={{ display: "grid", gap: 7 }}>
        <label htmlFor="binder-reference-name" style={labelStyle}>
          {translateUi("Name")}
        </label>
        <Input id="binder-reference-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus maxLength={160} disabled={saving} />
      </div>

      {props.showIcon ? <IconPicker value={icon} onChange={setIcon} label={translateUi("Icon")} /> : null}

      {props.showRank ? (
        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="binder-reference-rank" style={labelStyle}>
            {translateUi("Rank")}
          </label>
          <Select
            id="binder-reference-rank"
            value={rank ?? ""}
            onChange={(event) => setRank(event.target.value ? (event.target.value as DeityRank) : null)}
            disabled={saving}
            style={{ width: "100%" }}
            triggerStyle={{ padding: "10px 11px", color: rank ? DEITY_RANK_COLORS[rank] : theme.colors.muted, fontWeight: 800 }}
          >
            <option value="">{translateUi("None")}</option>
            {DEITY_RANKS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      {props.showDescription ? (
        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="binder-reference-description" style={labelStyle}>
            {translateUi("Description")}
          </label>
          <TextArea
            id="binder-reference-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={6}
            disabled={saving}
            placeholder={translateUi("Optional")}
          />
        </div>
      ) : null}

      {props.showDmNotes ? (
        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="binder-reference-dm-notes" style={labelStyle}>
            {translateUi("DM Notes")}
          </label>
          <TextArea
            id="binder-reference-dm-notes"
            value={dmNotes}
            onChange={(event) => setDmNotes(event.target.value)}
            rows={6}
            disabled={saving}
            placeholder={translateUi("Always hidden from players")}
          />
        </div>
      ) : null}

      {props.parentLabel ? (
        <div style={{ display: "grid", gap: 7 }}>
          <label htmlFor="binder-reference-parent" style={labelStyle}>
            {props.parentLabel}
          </label>
          <SearchableSelect
            id="binder-reference-parent"
            value={parentId}
            onChange={setParentId}
            disabled={saving}
            options={(props.parentOptions ?? []).map((option) => ({
              id: option.id,
              name: option.name,
              icon: option.icon,
              meta: props.parentLabel === "Parent" ? translateUi(PARENT_TYPE_LABELS[option.type] ?? option.type) : undefined,
            }))}
          />
        </div>
      ) : null}

      {hasOwnVisibility(props.type) ? <label style={{ display: "grid", gap: 7 }}>
        <span style={labelStyle}>{translateUi("Visibility")}</span>
        <Select value={visibility} onChange={(event) => setVisibility(event.target.value as "dm" | "public")}>
          <option value="dm">{translateUi("Private")}</option><option value="public">{translateUi("Public")}</option>
        </Select>
      </label> : null}
      {props.type === "deities" ? <label style={{ display: "grid", gap: 7 }}>
        <span style={labelStyle}>{translateUi("Portrait")}</span>
        <input type="file" accept="image/*" onChange={(event) => setImage(event.target.files?.[0] ?? null)} />
      </label> : null}
      {props.type === "locations" ? <label style={{ display: "grid", gap: 7 }}>
        <span style={labelStyle}>{translateUi("Location Map")}</span>
        <input type="file" accept="image/*" onChange={(event) => setMap(event.target.files?.[0] ?? null)} />
      </label> : null}
      {props.type === "organizations" ? <div style={{ display: "grid", gap: 7 }}>
        <label htmlFor="binder-reference-leader" style={labelStyle}>{translateUi("Leader")}</label>
        <SearchableSelect id="binder-reference-leader" value={leaderId} onChange={setLeaderId} options={relationshipOptions} disabled={saving} />
      </div> : null}
      {props.type === "deities" ? <div style={{ display: "grid", gap: 7 }}>
        <span style={labelStyle}>{translateUi("Domains")}</span>
        {relationshipOptions.map((option) => <label key={option.id} style={{ display: "flex", gap: 8 }}>
          <input type="checkbox" checked={domainIds.includes(option.id)} onChange={(event) => setDomainIds((current) => event.target.checked ? [...current, option.id] : current.filter((id) => id !== option.id))} />{option.name}
        </label>)}
      </div> : null}
      {optionsError ? <div role="alert">{translateUi("Could not load relationship options.")} <Button type="button" variant="ghost" onClick={() => setOptionsRetry((value) => value + 1)}>{translateUi("Retry")}</Button></div> : null}

      {error ? (
        <div role="alert" ref={errorRef} tabIndex={-1}
          style={{
            color: theme.colors.red,
            background: withAlpha(theme.colors.red, 0.1),
            border: `1px solid ${withAlpha(theme.colors.red, 0.3)}`,
            borderRadius: theme.radius.control,
            padding: "9px 11px",
          }}
        >
          {error}
        </div>
      ) : null}

      </fieldset>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 17 }}>
        <Button type="button" variant="ghost" onClick={() => void close()} disabled={saving}>
          {translateUi("Cancel")}
        </Button>
        <Button type="submit" disabled={saving || !name.trim()}>
          {saving ? translateUi("Saving…") : translateUi("Create {{value1}}", { value1: props.singularLabel })}
        </Button>
      </div>
    </form>
  );

  const title = `New ${props.singularLabel}`;
  const close = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (mayHaveSaved()) await props.onCreated();
      props.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to refresh records");
    } finally { setSaving(false); }
  };
  if (props.useDrawer) {
    return (
      <Drawer isOpen={props.isOpen} onClose={close} title={title} width="min(460px, 94vw)" hideFooter>
        {content}
      </Drawer>
    );
  }
  return (
    <Modal isOpen={props.isOpen} onClose={close} title={title} width={540} height="auto">
      {content}
    </Modal>
  );
}
