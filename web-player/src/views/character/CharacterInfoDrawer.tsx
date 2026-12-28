import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useEffect, useMemo, useState } from "react";
import { MarkdownRichText } from "@beholden/shared/ui";
import { GameIcon } from "@/icons/GameIcon";
import { fetchMyCharacter } from "@/services/actorApi";
import { C } from "@/lib/theme";
import { api, jsonInit } from "@/services/api";
import type { EditableSheetOverrideField, SheetOverrides } from "@/views/character/CharacterViewHelpers";
import type { AbilKey } from "@/views/character/CharacterSheetTypes";
import { Button } from "@/ui/Button";
import { Select } from "@/ui/Select";
import { useUiTranslation } from "@beholden/shared/i18n";

const identityInputStyle = {
  padding: "10px 12px", borderRadius: "var(--radius-ctrl)", border: `1px solid ${C.panelBorder}`,
  background: "rgba(255,255,255,0.05)", color: C.text, font: "inherit", resize: "vertical" as const,
};

export function CharacterInfoDrawer(props: {
  open: boolean;
  characterId: string;
  accentColor: string;
  identityFields: Array<[string, string]>;
  editableOverrideFields: EditableSheetOverrideField[];
  overridesDraft: SheetOverrides;
  abilityOverridesDraft: Partial<Record<AbilKey, number>>;
  overridesSaving: boolean;
  onClose: () => void;
  onSave: () => void | Promise<void>;
  onOverrideChange: (key: EditableSheetOverrideField["key"], value: number) => void;
  onAbilityOverrideChange: (key: AbilKey, value: number | null) => void;
}) {
  const t = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  type LinkedIdentity = { binderId: string; id: string; name: string; gender: string | null; age: number | null; backstory: string | null };
  const [biographyOpen, setBiographyOpen] = useState(false);
  const [biography, setBiography] = useState("");
  const [linked, setLinked] = useState<LinkedIdentity | null>(null);
  const [linkedError, setLinkedError] = useState<string | null>(null);
  const [linkedOpen, setLinkedOpen] = useState(false);
  const [linkedSaving, setLinkedSaving] = useState(false);
  const [linkedDraft, setLinkedDraft] = useState({ gender: "", age: "" });
  useEffect(() => {
    if (!props.open) return;
    const controller = new AbortController();
    setLinked(null);
    setBiography("");
    setBiographyOpen(false);
    setLinkedError(null);
    const loadSheetBiography = async () => {
      if (controller.signal.aborted) return;
      const character = await fetchMyCharacter(props.characterId).catch(() => null);
      if (!controller.signal.aborted && typeof character?.characterData?.biography === "string") setBiography(character.characterData.biography);
    };
    api<LinkedIdentity | null>(`/api/me/characters/${props.characterId}/binder-identity`, { signal: controller.signal }).then((value) => {
      if (controller.signal.aborted) return;
      if (!value) return loadSheetBiography();
      setLinked(value);
      setBiography(value.backstory ?? "");
      setLinkedDraft({ gender: value.gender ?? "", age: value.age == null ? "" : String(value.age) });
    }).catch(loadSheetBiography);
    return () => controller.abort();
  }, [props.characterId, props.open]);
  const displayedIdentityFields = useMemo(() => {
    if (!linked || props.identityFields.some(([label]) => label === "Age") || linked.age == null) return props.identityFields;
    return [...props.identityFields, ["Age", String(linked.age)] as [string, string]];
  }, [linked, props.identityFields]);
  if (!props.open) return null;
  return (
    <>
      <div
        onClick={props.onClose}
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(7,10,18,0.55)",
          zIndex: 70,
        }}
      />
      <div
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          width: "min(560px, 92vw)",
          bottom: 0,
          height: "100dvh",
          maxHeight: "100dvh",
          background: C.chrome,
          borderLeft: `1px solid ${C.panelBorder}`,
          boxShadow: "-16px 0 40px rgba(0,0,0,0.45)",
          zIndex: 71,
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "20px 24px",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: "var(--fs-hero)", fontWeight: 900, color: C.text, marginBottom: 4 }}>{t("Character Information")}</div>
            <div style={{ fontSize: "var(--fs-subtitle)", color: C.muted }}>{t("Identity details and sheet overrides.")}</div>
          </div>
          <Button variant="ghost" onClick={props.onClose}>
            {t("Close")}
          </Button>
        </div>

        <div
          style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: phone ? "contain" : undefined, WebkitOverflowScrolling: "touch", padding: 24, display: "flex", flexDirection: "column", gap: 24 }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <div style={{ fontSize: "var(--fs-small)", fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", color: props.accentColor }}>
                {t("Identity")}
              </div>
              {linked ? (
                <button
                  type="button"
                  title={t("Edit linked Binder identity")}
                  aria-label={t("Edit linked Binder identity")}
                  onClick={() => setLinkedOpen((value) => !value)}
                  style={{ border: 0, padding: 2, background: "transparent", color: props.accentColor, cursor: "pointer", display: "inline-flex" }}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" />
                    <path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1" />
                  </svg>
                </button>
              ) : null}
              <button
                type="button"
                aria-expanded={biographyOpen}
                aria-controls="character-biography"
                onClick={() => setBiographyOpen((value) => !value)}
                style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 0 5px 10px", border: 0, background: "transparent", color: biographyOpen ? props.accentColor : C.muted, cursor: "pointer", font: "inherit", fontSize: "var(--fs-small)", fontWeight: 600 }}
              >
                <GameIcon icon="game-icons:book-cover" size={16} />
                {t("Biography")}
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ transform: biographyOpen ? "rotate(180deg)" : undefined }}><path d="m6 9 6 6 6-6" /></svg>
              </button>
            </div>
            {displayedIdentityFields.length > 0 ? (
              <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
                {displayedIdentityFields.map(([label, value]) => (
                  <div
                    key={label}
                    style={{ padding: "10px 12px", borderRadius: "var(--radius-panel)", background: "rgba(255,255,255,0.04)", border: `1px solid ${C.panelBorder}` }}
                  >
                    <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                      {label}
                    </div>
                    <div style={{ fontSize: "var(--fs-subtitle)", fontWeight: 700, color: C.text, lineHeight: 1.25 }}>{value}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  padding: "14px 16px",
                  borderRadius: "var(--radius-panel)",
                  background: "rgba(255,255,255,0.04)",
                  border: `1px solid ${C.panelBorder}`,
                  color: C.muted,
                }}
              >
                {t("No character information filled in yet.")}
              </div>
            )}
            {biographyOpen ? <section id="character-biography" style={{ marginTop: 16, lineHeight: 1.65 }}>
              {biography ? <MarkdownRichText text={biography} binderId={linked?.binderId} /> : <div style={{ color: C.muted }}>{t("No biography yet.")}</div>}
            </section> : null}
            {linked && linkedOpen ? (
              <div
                style={{
                  marginTop: 12,
                  display: "grid",
                  gap: 10,
                  padding: 14,
                  borderRadius: "var(--radius-panel)",
                  background: "rgba(255,255,255,0.03)",
                  border: `1px solid ${C.panelBorder}`,
                }}
              >
                <strong style={{ color: C.text }}>{t("Linked Binder identity · {{name}}", { name: linked.name })}</strong>
                <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : "1fr 1fr", gap: 10 }}>
                  <label style={{ display: "grid", gap: 5, color: C.muted }}>
                    {t("Gender")}
                    <Select
                      value={linkedDraft.gender}
                      onChange={(event) => setLinkedDraft((value) => ({ ...value, gender: event.target.value }))}
                      style={{ width: "100%" }}
                      triggerStyle={identityInputStyle}
                    >
                      <option value="">{t("Select gender")}</option>
                      <option value="male">{t("Male")}</option>
                      <option value="female">{t("Female")}</option>
                    </Select>
                  </label>
                  <label style={{ display: "grid", gap: 5, color: C.muted }}>
                    {t("Age")}
                    <input
                      type="number"
                      min={0}
                      value={linkedDraft.age}
                      onChange={(event) => setLinkedDraft((value) => ({ ...value, age: event.target.value }))}
                      style={identityInputStyle}
                    />
                  </label>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  disabled={linkedSaving}
                  onClick={async () => {
                    setLinkedSaving(true);
                    setLinkedError(null);
                    try {
                      await api(
                        `/api/me/characters/${props.characterId}/binder-identity`,
                        jsonInit("PATCH", {
                          gender: linkedDraft.gender.trim() || null,
                          age: linkedDraft.age.trim() ? Number(linkedDraft.age) : null,
                        }),
                      );
                      setLinked((value) =>
                        value
                          ? {
                              ...value,
                              gender: linkedDraft.gender || null,
                              age: linkedDraft.age ? Number(linkedDraft.age) : null,
                                }
                          : value,
                      );
                    } catch (error) {
                      setLinkedError(error instanceof Error ? error.message : t("Unable to save Binder identity."));
                    } finally {
                      setLinkedSaving(false);
                    }
                  }}
                  style={{ justifySelf: "end" }}
                >
                  {linkedSaving ? t("Saving…") : t("Save Binder Identity")}
                </Button>
                {linkedError ? (
                  <div role="alert" style={{ color: C.red }}>
                    {linkedError}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div>
            <div
              style={{
                fontSize: "var(--fs-small)",
                fontWeight: 900,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                color: props.accentColor,
                marginBottom: 12,
              }}
            >
              {t("Overrides")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              {props.editableOverrideFields.map((field) => (
                <label key={field.key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span style={{ fontSize: "var(--fs-small)", color: C.muted, textTransform: "uppercase", letterSpacing: "0.08em" }}>{field.label}</span>
                  <input
                    type="number"
                    value={props.overridesDraft[field.key]}
                    onChange={(e) => {
                      const value = e.target.value;
                      props.onOverrideChange(field.key, value === "" || value === "-" ? 0 : Number(value));
                    }}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "var(--radius-panel)",
                      border: `1px solid ${C.panelBorder}`,
                      background: "rgba(255,255,255,0.05)",
                      color: C.text,
                      fontSize: "var(--fs-body)",
                      fontWeight: 700,
                      outline: "none",
                    }}
                  />
                  <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{field.help}</span>
                </label>
              ))}
            </div>
            <div
              style={{
                marginTop: 12,
                padding: "10px 12px",
                borderRadius: "var(--radius-panel)",
                background: "rgba(255,255,255,0.03)",
                border: `1px solid ${C.panelBorder}`,
              }}
            >
              <div style={{ fontSize: "var(--fs-tiny)", color: C.muted, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                {t("Ability score override")}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                {(
                  [
                    ["str", "STR"],
                    ["dex", "DEX"],
                    ["con", "CON"],
                    ["int", "INT"],
                    ["wis", "WIS"],
                    ["cha", "CHA"],
                  ] as [AbilKey, string][]
                ).map(([ability, label]) => (
                  <label key={ability} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span style={{ fontSize: "var(--fs-tiny)", color: C.muted, letterSpacing: "0.08em" }}>{label}</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      placeholder="--"
                      value={props.abilityOverridesDraft[ability] ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (!raw) {
                          props.onAbilityOverrideChange(ability, null);
                          return;
                        }
                        const value = Math.floor(Number(raw));
                        props.onAbilityOverrideChange(ability, Number.isFinite(value) ? value : null);
                      }}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "var(--radius-ctrl)",
                        border: `1px solid ${C.panelBorder}`,
                        background: "rgba(255,255,255,0.05)",
                        color: C.text,
                        fontSize: "var(--fs-body)",
                        fontWeight: 700,
                        outline: "none",
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            padding: "24px 24px calc(24px + env(safe-area-inset-bottom, 0px))",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            display: "flex",
            justifyContent: "flex-end",
            gap: 12,
            flexShrink: 0,
          }}
        >
          <Button variant="ghost" onClick={props.onClose}>
            {t("Cancel")}
          </Button>
          <Button variant="primary" onClick={() => void props.onSave()} disabled={props.overridesSaving}>
            {props.overridesSaving ? t("Saving...") : t("Save")}
          </Button>
        </div>
      </div>
    </>
  );
}
