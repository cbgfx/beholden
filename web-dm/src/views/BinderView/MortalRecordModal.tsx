import { newId } from "@beholden/shared/ui/newId";
import { useUiMessages, useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Drawer } from "@/components/overlay/Drawer";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import { Select } from "@/ui/Select";
import { TextArea } from "@/ui/TextArea";
import { theme } from "@/theme/theme";
import { SearchableSelect, type SearchableSelectOption } from "@/components/SearchableSelect";
import { resolveAssetUrl } from "@/services/api";
import type { BinderMortal, BinderMortalInput, MortalOptions, MortalType } from "@/services/binderMortalApi";

type Option = SearchableSelectOption;
type AttackOverrideRow = { id: string; name: string; toHit: string; damage: string; damageType: string };

function SearchableOption(props: {
  id: string;
  label: string;
  selectedId: string;
  options: Option[];
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  return <div style={propertyRowStyle}>
    <label htmlFor={props.id} style={propertyLabelStyle}>{props.label}</label>
    <SearchableSelect id={props.id} value={props.selectedId} onChange={props.onChange} options={props.options} disabled={props.disabled} />
  </div>;
}

const labelStyle: React.CSSProperties = {
  color: theme.colors.muted,
  fontSize: "var(--fs-small)",
  fontWeight: 750,
  letterSpacing: "0.05em",
  textTransform: "uppercase",
};

const propertyRowStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "112px minmax(0, 1fr)",
  alignItems: "center",
  gap: 12,
  minHeight: 42,
};

const propertyLabelStyle: React.CSSProperties = {
  color: theme.colors.muted,
  fontSize: "var(--fs-body)",
  fontWeight: 700,
};

export function MortalRecordModal(props: {
  isOpen: boolean;
  record: BinderMortal | null;
  binderCurrentDate: number | null;
  options: MortalOptions;
  requireNpcStatblock?: boolean;
  onClose: () => void;
  onSave: (input: BinderMortalInput, image: File | null) => Promise<void>;
}) {
  const translateMessage = useUiMessages("dmUi");
  const translateUi = useUiTranslation("dmUi");
  const grouped = useMemo(() => ({
    races: props.options.records.filter((item) => item.type === "race"),
    positions: props.options.records.filter((item) => item.type === "position"),
    organizations: props.options.records.filter((item) => item.type === "organization"),
    locations: props.options.records.filter((item) => item.type === "location" || item.type === "poi"),
  }), [props.options]);
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<"dm" | "public">("dm");
  const [mortalType, setMortalType] = useState<MortalType>("npc");
  const [raceId, setRaceId] = useState("");
  const [gender, setGender] = useState<"" | "male" | "female">("");
  const [birthDate, setBirthDate] = useState("");
  const [ageInput, setAgeInput] = useState("");
  const [deathDate, setDeathDate] = useState("");
  const [locationId, setLocationId] = useState("");
  const [organizationIds, setOrganizationIds] = useState<string[]>([]);
  const [organizationPickerId, setOrganizationPickerId] = useState("");
  const [positionId, setPositionId] = useState("");
  const [className, setClassName] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [monsterId, setMonsterId] = useState("");
  const [hpMax, setHpMax] = useState("1");
  const [hpCurrent, setHpCurrent] = useState("1");
  const [ac, setAc] = useState("10");
  const [attackOverrides, setAttackOverrides] = useState<AttackOverrideRow[]>([]);
  const [mechanicsDirty, setMechanicsDirty] = useState(false);
  const [notes, setNotes] = useState("");
  const [dmNotes, setDmNotes] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncedRecordKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!props.isOpen) {
      syncedRecordKeyRef.current = null;
      return;
    }
    // A background reload (e.g. this tab regaining focus after the native file picker closes)
    // hands down new `options`/`grouped.races` references without the record actually changing.
    // Only re-sync form state on an open/record transition, not on every such reference change —
    // otherwise an in-progress portrait selection gets silently wiped mid-edit.
    const recordKey = props.record?.id ?? "new";
    if (syncedRecordKeyRef.current === recordKey) return;
    syncedRecordKeyRef.current = recordKey;
    const linkedPlayer = (props.record?.player?.id
      ? props.options.players.find((player) => player.id === props.record?.player?.id)
      : undefined)
      ?? (props.record?.characterId
        ? props.options.players.find((player) => player.characterId === props.record?.characterId)
        : undefined);
    const matchingRace = linkedPlayer
      ? grouped.races.find((race) => race.name.toLocaleLowerCase() === linkedPlayer.species?.trim().toLocaleLowerCase())
      : undefined;
    setName(props.record?.name ?? "");
    setVisibility(props.record?.visibility === "public" ? "public" : "dm");
    setMortalType(props.record?.mortalType ?? "npc");
    setRaceId(matchingRace?.id ?? props.record?.race?.id ?? "");
    const linkedGender = linkedPlayer?.gender === "male" || linkedPlayer?.gender === "female" ? linkedPlayer.gender : null;
    setGender(linkedGender ?? props.record?.gender ?? (props.record ? "" : "male"));
    const linkedAge = Number(linkedPlayer?.age?.replaceAll(",", ""));
    const linkedYear = linkedPlayer?.campaignCurrentDate ?? props.binderCurrentDate;
    const linkedBirthDate = Number.isFinite(linkedAge) && linkedYear !== null && Number.isFinite(linkedYear)
      ? String(linkedYear - linkedAge)
      : null;
    setBirthDate(linkedBirthDate ?? props.record?.birthDate ?? "");
    setDeathDate(props.record?.deathDate ?? "");
    setLocationId(props.record?.location?.id ?? "");
    setOrganizationIds(props.record?.organizations.map((organization) => organization.id) ?? []);
    setOrganizationPickerId("");
    setPositionId(props.record?.position?.id ?? "");
    setClassName(props.record?.className ?? "");
    setPlayerId(props.record?.player?.id ?? "");
    setMonsterId(props.record?.monsterId ?? "");
    setHpMax(String(props.record?.npcMechanics?.hpMax ?? 1));
    setHpCurrent(String(props.record?.npcMechanics?.hpCurrent ?? props.record?.npcMechanics?.hpMax ?? 1));
    setAc(String(props.record?.npcMechanics?.ac ?? 10));
    setAttackOverrides(Object.entries(props.record?.npcMechanics?.attackOverrides ?? {}).map(([attackName, override], index) => ({ id: `${recordKey}:${index}`, name: attackName, toHit: override.toHit === undefined ? "" : String(override.toHit), damage: override.damage ?? "", damageType: override.damageType ?? "" })));
    setMechanicsDirty(false);
    setNotes(props.record?.notes ?? "");
    setDmNotes(props.record?.dmNotes ?? "");
    setImage(null);
    setImagePreview(linkedPlayer?.imageUrl ?? props.record?.imageUrl ?? null);
    const born = Number(props.record?.birthDate?.replaceAll(",", ""));
    const end = props.record?.deathDate
      ? Number(props.record.deathDate.replaceAll(",", ""))
      : props.binderCurrentDate;
    setAgeInput(linkedPlayer?.age ?? (Number.isFinite(born) && end !== null && Number.isFinite(end) ? String(Math.max(0, end - born)) : ""));
    setError(null);
  }, [props.isOpen, props.record, props.options.players, grouped.races, props.binderCurrentDate]);

  useEffect(() => () => {
    if (imagePreview?.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  function selectPortrait(file: File | null) {
    if (!file) return;
    setImage(file);
    setImagePreview(URL.createObjectURL(file));
  }

  function resetPortraitSelection() {
    setImage(null);
    setImagePreview(props.record?.imageUrl ?? null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !gender) return;
    if (props.requireNpcStatblock && mortalType === "npc" && !monsterId) {
      setError(translateMessage("Choose a statblock before creating this Important NPC."));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const namedAttacks = attackOverrides.filter((attack) => attack.name.trim());
      const duplicateAttack = namedAttacks.find((attack, index) => namedAttacks.findIndex((candidate) => candidate.name.trim().toLocaleLowerCase() === attack.name.trim().toLocaleLowerCase()) !== index);
      if (duplicateAttack) { setError(`Attack names must be unique: ${duplicateAttack.name.trim()}`); setSaving(false); return; }
      const attackOverrideMap: NonNullable<BinderMortalInput["attackOverrides"]> = {};
      for (const attack of namedAttacks) {
        attackOverrideMap[attack.name.trim()] = {
          ...(attack.toHit.trim() ? { toHit: Number(attack.toHit) } : {}),
          ...(attack.damage.trim() ? { damage: attack.damage.trim() } : {}),
          ...(attack.damageType.trim() ? { damageType: attack.damageType.trim() } : {}),
        };
      }
      const selectedLinkedClassName = playerId
        ? props.options.players.find((player) => player.id === playerId)?.className
        : (props.record?.characterId && !props.record.player
          ? props.options.players.find((player) => player.characterId === props.record?.characterId)?.className
          : null);
      await props.onSave({
        name: name.trim(),
        ...(!props.record ? { visibility } : {}),
        mortalType,
        raceId: raceId || null,
        gender,
        birthDate: birthDate.trim() || null,
        deathDate: deathDate.trim() || null,
        locationId: locationId || null,
        organizationIds,
        positionId: positionId || null,
        className: mortalType === "player_character" ? (selectedLinkedClassName || className).trim() || null : null,
        notes: notes.trim() || null,
        dmNotes: dmNotes.trim() || null,
        playerId: mortalType === "player_character" ? playerId || null : null,
        monsterId: mortalType === "npc" ? monsterId || null : null,
        ...(mortalType === "npc" && mechanicsDirty ? {
          hpMax: Math.max(1, Number(hpMax) || 1),
          hpCurrent: Math.max(0, Number(hpCurrent) || 0),
          ac: Math.max(0, Number(ac) || 0),
          attackOverrides: Object.keys(attackOverrideMap).length ? attackOverrideMap : null,
        } : {}),
      }, image);
      props.onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translateMessage("Unable to save Mortal."));
    } finally {
      setSaving(false);
    }
  }

  const property = (label: string, control: React.ReactNode) =>
    <div style={propertyRowStyle}><div style={propertyLabelStyle}>{label}</div><div style={{ minWidth: 0 }}>{control}</div></div>;
  const playerLabel = (player: MortalOptions["players"][number]) =>
    `${player.characterName || "Unnamed character"} — ${player.playerName || "No player name"} (${player.campaignName})`;

  const dead = Boolean(deathDate.trim());
  const birthYear = Number(birthDate);
  const endYear = dead ? Number(deathDate) : props.binderCurrentDate;
  const age = birthDate.trim() && Number.isFinite(birthYear) && endYear !== null && Number.isFinite(endYear)
    ? Math.max(0, endYear - birthYear)
    : null;
  const availablePlayers = props.options.players.filter((player) => !player.linkedMortalId || player.id === props.record?.player?.id);

  function setAgeAndBirth(value: string, selectedPlayerId = playerId) {
    setAgeInput(value);
    const numericAge = Number(value.replaceAll(",", "").trim());
    if (!value.trim()) return;
    const selectedPlayer = props.options.players.find((player) => player.id === selectedPlayerId);
    const currentYear = deathDate.trim() ? Number(deathDate.replaceAll(",", "")) : selectedPlayer?.campaignCurrentDate ?? props.binderCurrentDate;
    if (Number.isFinite(numericAge) && numericAge >= 0 && currentYear !== null && Number.isFinite(currentYear)) {
      setBirthDate(String(currentYear - numericAge));
    }
  }

  useEffect(() => {
    if (!props.isOpen || birthDate.trim() || !ageInput.trim()) return;
    const year = props.binderCurrentDate;
    const numericAge = Number(ageInput.replaceAll(",", ""));
    if (year !== null && Number.isFinite(year) && Number.isFinite(numericAge) && numericAge >= 0) {
      setBirthDate(String(year - numericAge));
    }
  }, [props.isOpen, props.binderCurrentDate, ageInput, birthDate]);

  function linkPlayer(nextPlayerId: string) {
    setPlayerId(nextPlayerId);
    const player = props.options.players.find((item) => item.id === nextPlayerId);
    if (!player) return;
    const matchingRace = grouped.races.find((race) => race.name.toLocaleLowerCase() === player.species?.trim().toLocaleLowerCase());
    if (matchingRace) setRaceId(matchingRace.id);
    if (player.gender === "male" || player.gender === "female") setGender(player.gender);
    if (player.imageUrl) setImagePreview(player.imageUrl);
    if (player.age) setAgeAndBirth(player.age, player.id);
  }

  function selectStatblock(nextMonsterId: string) {
    setMonsterId(nextMonsterId);
    const monster = props.options.monsters.find((item) => item.id === nextMonsterId);
    if (monster) {
      setHpMax(String(monster.hpMax));
      setHpCurrent(String(monster.hpMax));
      setAc(String(monster.ac));
      setMechanicsDirty(true);
    } else {
      setMechanicsDirty(false);
    }
    setAttackOverrides([]);
  }

  const footer = <div style={{ display: "grid", gap: 8, width: "100%" }}>
    {error ? <div role="alert" style={{ color: theme.colors.red, fontSize: "var(--fs-small)", textAlign: "right" }}>{error}</div> : null}
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      <Button type="button" variant="ghost" onClick={props.onClose} disabled={saving}>{translateUi("Cancel")}</Button>
      <Button type="submit" form="binder-mortal-form" disabled={saving || !name.trim() || !gender || Boolean(props.requireNpcStatblock && mortalType === "npc" && !monsterId)}>{saving ? translateUi("Saving…") : props.record ? translateUi("Save Changes") : props.requireNpcStatblock ? translateUi("Create Important NPC") : translateUi("Create Mortal")}</Button>
    </div>
  </div>;

  return (
    <Drawer
      isOpen={props.isOpen}
      onClose={props.onClose}
      title={props.record ? translateUi("Edit Mortal") : translateUi("New Mortal")}
      footer={footer}
      width="min(440px, 94vw)"
    >
      <form id="binder-mortal-form" onSubmit={(event) => void submit(event)} style={{ display: "grid", gap: 5 }}>
        <div style={{ display: "grid", gridTemplateColumns: "78px minmax(0, 1fr)", gap: 12, alignItems: "center", marginBottom: 8 }}>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={(event) => {
              selectPortrait(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
            disabled={saving}
          />
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={saving}
            title={imagePreview ? translateUi("Change portrait") : translateUi("Add portrait")}
            aria-label={imagePreview ? translateUi("Change portrait") : translateUi("Add portrait")}
            style={{
              width: 78,
              height: 78,
              padding: 0,
              borderRadius: 10,
              border: `2px dashed ${imagePreview ? theme.colors.accentHighlight : theme.colors.panelBorder}`,
              background: imagePreview ? "#000" : theme.colors.inputBg,
              color: theme.colors.muted,
              cursor: saving ? "default" : "pointer",
              overflow: "hidden",
            }}
          >
            {imagePreview ? (
              <img src={resolveAssetUrl(imagePreview) ?? undefined} alt={translateUi("Mortal portrait")} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <span style={{ opacity: 0.55 }}>{translateUi("Portrait")}</span>
            )}
          </button>
          <Input
            aria-label={translateUi("Name")}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
            maxLength={160}
            disabled={saving}
            placeholder={translateUi("Mortal name")}
            style={{ fontSize: "var(--fs-title)", fontWeight: 850 }}
          />
        </div>
        {!props.record ? property(translateUi("Visibility"), <Select value={visibility} disabled={saving} onChange={(event) => setVisibility(event.target.value as "dm" | "public")}><option value="dm">{translateUi("Private")}</option><option value="public">{translateUi("Public")}</option></Select>) : null}
          {property(
          "Type",
          <Select style={{ width: "100%" }} value={mortalType} onChange={(event) => setMortalType(event.target.value as MortalType)} disabled={saving}>
            <option value="npc">{translateUi("NPC")}</option>
            <option value="player_character">{translateUi("Player Character")}</option>
          </Select>,
        )}
        {mortalType === "player_character" ? (
          property(
            "Existing player",
            <SearchableSelect
              value={playerId}
              onChange={linkPlayer}
              disabled={saving}
              options={availablePlayers.map((player) => ({ id: player.id, name: playerLabel(player) }))}
            />,
          )
        ) : (
          <SearchableOption
            id="mortal-monster"
            label={translateUi("Statblock{{value1}}", { value1: props.requireNpcStatblock ? " *" : "" })}
            selectedId={monsterId}
            options={props.options.monsters ?? []}
            onChange={selectStatblock}
            disabled={saving}
          />
        )}
        {mortalType === "npc" ? (
          <details open={Boolean(props.record)} style={{ margin: "8px 0", borderTop: `1px solid ${theme.colors.panelBorder}`, paddingTop: 10 }}>
            <summary style={{ color: theme.colors.muted, cursor: "pointer", fontWeight: 750 }}>{translateUi("Canonical mechanics")}</summary>
            <div style={{ display: "grid", gap: 5, marginTop: 8 }}>
              {property(
                "Max HP",
                <Input
                  type="number"
                  min={1}
                  value={hpMax}
                  onChange={(event) => {
                    setHpMax(event.target.value);
                    setMechanicsDirty(true);
                  }}
                  disabled={saving}
                />,
              )}
              {property(
                "Current HP",
                <Input
                  type="number"
                  min={0}
                  value={hpCurrent}
                  onChange={(event) => {
                    setHpCurrent(event.target.value);
                    setMechanicsDirty(true);
                  }}
                  disabled={saving}
                />,
              )}
              {property(
                "AC",
                <Input
                  type="number"
                  min={0}
                  value={ac}
                  onChange={(event) => {
                    setAc(event.target.value);
                    setMechanicsDirty(true);
                  }}
                  disabled={saving}
                />,
              )}
              <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div style={labelStyle}>{translateUi("Attack overrides")}</div>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => {
                      setAttackOverrides((rows) => [...rows, { id: newId(), name: "", toHit: "", damage: "", damageType: "" }]);
                      setMechanicsDirty(true);
                    }}
                  >
                    {translateUi("+ Attack")}
                  </Button>
                </div>
                {attackOverrides.length ? (
                  attackOverrides.map((attack) => {
                    const update = (field: keyof Omit<AttackOverrideRow, "id">, value: string) => {
                      setAttackOverrides((rows) => rows.map((row) => (row.id === attack.id ? { ...row, [field]: value } : row)));
                      setMechanicsDirty(true);
                    };
                    return (
                      <div
                        key={attack.id}
                        style={{
                          display: "grid",
                          gap: 7,
                          padding: 10,
                          border: `1px solid ${theme.colors.panelBorder}`,
                          borderRadius: theme.radius.control,
                          background: "rgba(255,255,255,0.025)",
                        }}
                      >
                        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 72px 32px", gap: 7 }}>
                          <Input
                            aria-label={translateUi("Attack name")}
                            value={attack.name}
                            onChange={(event) => update("name", event.target.value)}
                            placeholder={translateUi("Attack name")}
                            disabled={saving}
                          />
                          <Input
                            aria-label={translateUi("{{value1}} to hit", { value1: attack.name || "Attack" })}
                            type="number"
                            value={attack.toHit}
                            onChange={(event) => update("toHit", event.target.value)}
                            placeholder={translateUi("+Hit")}
                            disabled={saving}
                          />
                          <button
                            type="button"
                            aria-label={translateUi("Remove {{value1}}", { value1: attack.name || "attack" })}
                            title={translateUi("Remove attack")}
                            disabled={saving}
                            onClick={() => {
                              setAttackOverrides((rows) => rows.filter((row) => row.id !== attack.id));
                              setMechanicsDirty(true);
                            }}
                            style={{
                              border: `1px solid ${theme.colors.panelBorder}`,
                              borderRadius: 7,
                              background: "transparent",
                              color: theme.colors.red,
                              cursor: "pointer",
                              fontSize: 18,
                            }}
                          >
                            ×
                          </button>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 7 }}>
                          <Input
                            aria-label={translateUi("{{value1}} damage", { value1: attack.name || "Attack" })}
                            value={attack.damage}
                            onChange={(event) => update("damage", event.target.value)}
                            placeholder={translateUi("Damage, e.g. 1d8+5")}
                            disabled={saving}
                          />
                          <Input
                            aria-label={translateUi("{{value1}} damage type", { value1: attack.name || "Attack" })}
                            value={attack.damageType}
                            onChange={(event) => update("damageType", event.target.value)}
                            placeholder={translateUi("Damage type")}
                            disabled={saving}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div style={{ color: theme.colors.muted, fontSize: "var(--fs-small)", padding: "4px 0" }}>
                    {translateUi("No attack overrides. The linked statblock attacks remain unchanged.")}
                  </div>
                )}
              </div>
              <div style={{ color: theme.colors.muted, fontSize: "var(--fs-small)" }}>
                {translateUi("These values belong to the Binder NPC and update every linked iNPC and combatant.")}
              </div>
            </div>
          </details>
        ) : null}
        {mortalType === "player_character" &&
          (() => {
            const linkedClassName = playerId
              ? props.options.players.find((player) => player.id === playerId)?.className
              : (props.record?.characterId && !props.record.player
                ? props.options.players.find((player) => player.characterId === props.record?.characterId)?.className
                : null);
            return property(
              "Class",
              linkedClassName ? (
                <Input value={linkedClassName} disabled readOnly title={translateUi("Derived from the linked player character")} />
              ) : (
                <Input value={className} onChange={(event) => setClassName(event.target.value)} placeholder={translateUi("e.g. Wizard")} disabled={saving} />
              ),
            );
          })()}
        <SearchableOption id="mortal-race" label={translateUi("Race")} selectedId={raceId} options={grouped.races} onChange={setRaceId} disabled={saving} />
        {property(
          "Gender",
          <Select value={gender} onChange={(event) => setGender(event.target.value as typeof gender)} disabled={saving}>
            <option value="" disabled>
              {translateUi("Select gender")}
            </option>
            <option value="male">{translateUi("Male")}</option>
            <option value="female">{translateUi("Female")}</option>
          </Select>,
        )}
        {property(
          "Age",
          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <Input
              aria-label="Age"
              value={ageInput}
              onChange={(event) => setAgeAndBirth(event.target.value)}
              inputMode="numeric"
              placeholder={age === null ? translateUi("None") : String(age)}
              disabled={saving}
              style={{ width: 90 }}
            />
            {props.binderCurrentDate === null && !deathDate.trim() ? <span style={{ color: theme.colors.muted }}>Set the current date to calculate a birth year.</span> : null}
            <span
              style={{
                display: "inline-flex",
                padding: "2px 7px",
                borderRadius: 5,
                fontSize: "var(--fs-small)",
                lineHeight: 1.35,
                fontWeight: 800,
                color: "#fff",
                background: dead ? theme.colors.red : theme.colors.green,
              }}
            >
              {dead ? translateUi("Dead") : translateUi("Alive")}
            </span>
          </div>,
        )}
        {property(
          "Date of birth",
          <Input aria-label="Date of birth" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} placeholder={translateUi("None")} disabled={saving} />,
        )}
        {property(
          "Date of death",
          <Input value={deathDate} onChange={(event) => setDeathDate(event.target.value)} placeholder={translateUi("None")} disabled={saving} />,
        )}
        <SearchableOption
          id="mortal-location"
          label={translateUi("Location")}
          selectedId={locationId}
          options={grouped.locations}
          onChange={setLocationId}
          disabled={saving}
        />
        {property(
          "Organizations",
          <div style={{ display: "grid", gap: 7 }}>
            {organizationIds.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {organizationIds.map((organizationId) => {
                  const organization = grouped.organizations.find((candidate) => candidate.id === organizationId);
                  if (!organization) return null;
                  return (
                    <span
                      key={organizationId}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "4px 7px",
                        border: `1px solid ${theme.colors.panelBorder}`,
                        borderRadius: 999,
                        color: theme.colors.text,
                      }}
                    >
                      {organization.name}
                      <button
                        type="button"
                        aria-label={translateUi("Remove {{value1}}", { value1: organization.name })}
                        title={translateUi("Remove {{value1}}", { value1: organization.name })}
                        disabled={saving}
                        onClick={() => setOrganizationIds((ids) => ids.filter((id) => id !== organizationId))}
                        style={{ padding: 0, border: 0, background: "none", color: theme.colors.muted, cursor: "pointer", font: "inherit", lineHeight: 1 }}
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}
            <SearchableSelect
              id="mortal-organization"
              value={organizationPickerId}
              placeholder={translateUi("Add an organization…")}
              options={grouped.organizations.filter((organization) => !organizationIds.includes(organization.id))}
              disabled={saving}
              onChange={(organizationId) => {
                if (organizationId) setOrganizationIds((ids) => (ids.includes(organizationId) ? ids : [...ids, organizationId]));
                setOrganizationPickerId("");
              }}
            />
          </div>,
        )}
        <SearchableOption
          id="mortal-position"
          label={translateUi("Position")}
          selectedId={positionId}
          options={grouped.positions}
          onChange={setPositionId}
          disabled={saving}
        />
        {image ? (
          <button
            type="button"
            onClick={resetPortraitSelection}
            disabled={saving}
            style={{
              justifySelf: "start",
              padding: 0,
              border: 0,
              background: "none",
              color: theme.colors.muted,
              cursor: "pointer",
              font: "inherit",
              fontSize: "var(--fs-small)",
            }}
          >
            {translateUi("Undo portrait selection")}
          </button>
        ) : null}
        <details
          open={Boolean(props.record?.notes || props.record?.dmNotes)}
          style={{ marginTop: 8, borderTop: `1px solid ${theme.colors.panelBorder}`, paddingTop: 10 }}
        >
          <summary style={{ color: theme.colors.muted, cursor: "pointer", fontWeight: 750, padding: "4px 0 8px" }}>{translateUi("Notes")}</summary>
          <div style={{ display: "grid", gap: 12 }}>
            <div style={{ display: "grid", gap: 6 }}>
              <div style={labelStyle}>{translateUi("Notes")}</div>
              <TextArea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} placeholder={translateUi("None")} disabled={saving} />
            </div>
            <div style={{ display: "grid", gap: 6 }}>
              <div style={labelStyle}>{translateUi("DM Notes")}</div>
              <TextArea value={dmNotes} onChange={(event) => setDmNotes(event.target.value)} rows={3} placeholder={translateUi("None")} disabled={saving} />
            </div>
          </div>
        </details>
      </form>
    </Drawer>
  );
}
