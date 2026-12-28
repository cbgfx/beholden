import { downloadBlob } from "@beholden/shared/ui/downloadBlob";
import { CharacterRequirementsBadge } from "@/ui/CharacterRequirementsBadge";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React, { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, apiBlob, resolveAssetUrl } from "@/services/api";
import { imageUploadForm } from "@beholden/shared/api/imageUpload";
import { fetchMyCharacter } from "@/services/actorApi";
import { C } from "@/lib/theme";
import { IconPlayer } from "@/icons";
import type { FlatCharacterSheetDto } from "@beholden/shared/api";
import { HealthBar } from "@beholden/shared/ui";
import { Button } from "@/ui/Button";
import type { UserCharacter } from "./playerHomeState";

export function CharacterRow({ ch, onOpen, onRefresh, onError }: {
  ch: UserCharacter;
  onOpen: (id: string) => void;
  onRefresh: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const translateUi = useUiTranslation("playerUi");
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const actionsRef = useRef<HTMLDetailsElement>(null);
  const [uploading, setUploading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const color = ch.color ?? C.accentHl;
  // The worked-out maximum (items, feats) comes with the character; only an import still carries
  // it in the character's data.
  const storedDerivedHpMax = Number(ch.derivedHpMax ?? ch.characterData?.derivedHpMax);
  const displayedHpMax = Number.isFinite(storedDerivedHpMax) && storedDerivedHpMax >= 1
    ? Math.floor(storedDerivedHpMax)
    : ch.hpMax;
  const hpPct = displayedHpMax > 0 ? Math.max(0, Math.min(100, Math.round((ch.hpCurrent / displayedHpMax) * 100))) : 0;
  const hpColor = hpPct <= 0 ? "#6b7280" : hpPct < 25 ? C.colorPinkRed : hpPct < 50 ? C.colorOrange : hpPct < 75 ? C.colorGold : "#4ade80";
  const hpLabel = hpPct <= 0 ? "Down" : hpPct < 25 ? "Critical" : hpPct < 50 ? "Bloodied" : hpPct < 75 ? "Bloody" : "Healthy";
  const actionStyle: React.CSSProperties = {
    flex: "1 0 auto",
    padding: "8px",
    fontSize: "var(--fs-small)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    whiteSpace: "nowrap",
  };
  const menuActionStyle: React.CSSProperties = { textAlign: "start", fontSize: "var(--fs-small)" };

  function closeActions() {
    const actions = actionsRef.current;
    if (!actions) return;
    actions.open = false;
    actions.querySelector("summary")?.focus();
  }

  async function handleImageSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const fd = await imageUploadForm(file);
      await api(`/api/me/characters/${ch.id}/image`, { method: "POST", body: fd });
      await onRefresh();
    } catch (err) { console.error(err); }
    finally { setUploading(false); }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await api(`/api/me/characters/${ch.id}`, { method: "DELETE" });
      const raw = localStorage.getItem("beholden:lastCharacter");
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { id?: string };
          if (parsed?.id === ch.id) {
            localStorage.removeItem("beholden:lastCharacter");
            window.dispatchEvent(new Event("beholden:lastCharacter"));
          }
        } catch {}
      }
      await onRefresh();
    } catch (err) { console.error(err); }
    finally { setDeleting(false); setConfirmDelete(false); }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const [character, { buildCharacterExportV2 }, { encodeCharacterPortrait }, { buildExportFilename, normalizeCharacterTransfer }] = await Promise.all([
        fetchMyCharacter(ch.id),
        import("@beholden/shared/domain/characterExport"),
        import("./characterPortraitTransfer"),
        import("./PlayerHomeUtils"),
      ]);
      const normalizedCharacter = normalizeCharacterTransfer(character as unknown as Record<string, unknown>) as unknown as FlatCharacterSheetDto;
      const payload = buildCharacterExportV2(normalizedCharacter);
      if (character.imageUrl) payload.portrait = await encodeCharacterPortrait(await apiBlob(resolveAssetUrl(character.imageUrl) ?? character.imageUrl));
      downloadBlob(buildExportFilename(ch.name), new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    } catch (err) {
      console.error(err);
      onError("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function setActive(isActive: boolean) {
    try {
      await api(`/api/me/characters/${ch.id}/activity`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      await onRefresh();
    } catch (err) {
      console.error(err);
      onError(`Could not ${isActive ? "restore" : "archive"} character.`);
    }
  }

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
      background: C.panelBg,
      border: `1px solid ${confirmDelete ? "rgba(248,113,113,0.35)" : `color-mix(in srgb, ${color} ${isHovered ? 40 : 20}%, transparent)`}`,
      borderRadius: "var(--radius-ctrl)",
      minWidth: 0,
      padding: 12,
      display: "flex",
      flexDirection: "column",
      gap: 10,
      transition: "border-color 180ms ease",
    }}>
      <input ref={fileRef} type="file" accept="image/*" onChange={handleImageSelected} style={{ display: "none" }} />

      {/* Top row: portrait + info + AC */}
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {/* Portrait */}
        <div
          onClick={() => fileRef.current?.click()}
          title={translateUi("Click to change portrait")}
          style={{
            width: 54, height: 54, borderRadius: "var(--radius-ctrl)", flexShrink: 0, cursor: "pointer",
            overflow: "hidden", position: "relative",
            background: `${color}22`, border: `2px solid ${color}55`,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
          {ch.imageUrl
            ? <img src={resolveAssetUrl(ch.imageUrl) ?? undefined} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : <IconPlayer size={28} style={{ opacity: 0.4 }} />}
          {uploading && (
            <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "var(--fs-tiny)", color: "#fff" }}>…</div>
          )}
        </div>

        {/* Info — clickable to open sheet */}
        <Link to={`/characters/${ch.id}`} style={{ flex: 1, minWidth: 0, cursor: "pointer", textDecoration: "none", color: "inherit" }} onClick={(event) => {
          if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onOpen(ch.id); }
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "var(--fs-body)", fontWeight: 800, color: C.text }}>
            <span style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ch.name}</span>
            <CharacterRequirementsBadge characterId={ch.id} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
            <span style={{ fontSize: "var(--fs-small)", color: C.muted, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {[ch.className, ch.species].filter(Boolean).join(" · ")}
            </span>
            {ch.ruleset && (
              <span style={{
                fontSize: "var(--fs-tiny)", fontWeight: 800, padding: "1px 6px", borderRadius: 20, flexShrink: 0,
                background: ch.ruleset === "5e" ? "rgba(148,163,184,0.15)" : "rgba(96,165,250,0.15)",
                border: `1px solid ${ch.ruleset === "5e" ? "rgba(148,163,184,0.4)" : "rgba(96,165,250,0.4)"}`,
                color: ch.ruleset === "5e" ? "#94a3b8" : "#60a5fa",
              }}>
                {ch.ruleset}
              </span>
            )}
          </div>
          <div style={{ fontSize: "var(--fs-small)", color, fontWeight: 700, marginTop: 1 }}>{translateUi("Level")} {ch.level}</div>
        </Link>

        {/* AC badge */}
        <div style={{
          display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
          background: "rgba(255,255,255,0.06)", borderRadius: "var(--radius-ctrl)", padding: "4px 10px", flexShrink: 0,
        }}>
          <span style={{ fontSize: "var(--fs-title)", fontWeight: 900, color: C.text }}>{ch.ac}</span>
          <span style={{ fontSize: "var(--fs-tiny)", color: C.muted, fontWeight: 600 }}>{translateUi("AC")}</span>
        </div>
      </div>

      {/* HP bar */}
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
          <span style={{ fontSize: "var(--fs-small)", color: hpColor, fontWeight: 700 }}>{hpLabel}</span>
          <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{ch.hpCurrent} / {displayedHpMax}</span>
        </div>
        <HealthBar
          current={ch.hpCurrent}
          max={displayedHpMax}
          height={3}
          radius={3}
          trackColor="rgba(255,255,255,0.08)"
          fillColor={hpColor}
          transition="width 0.4s ease"
        />
      </div>

      {/* Campaigns */}
      {ch.campaigns.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {ch.campaigns.map((c) => (
            <span key={c.id} style={{
              fontSize: "var(--fs-small)", padding: "2px 8px", borderRadius: 20, fontWeight: 600,
              background: `${color}18`, border: `1px solid ${color}44`, color,
            }}>
              {c.campaignName}
            </span>
          ))}
        </div>
      )}

      {/* Actions */}
      {confirmDelete ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: "auto" }}>
          <span style={{ fontSize: "var(--fs-small)", color: C.colorPinkRed, flex: 1 }}>{translateUi("Delete this character?")}</span>
          <Button variant="danger" disabled={deleting} onClick={handleDelete} style={{ flexShrink: 0 }}>
            {deleting ? "…" : translateUi("Yes, delete")}
          </Button>
          <Button variant="ghost" onClick={() => setConfirmDelete(false)} style={{ flexShrink: 0 }}>{translateUi("Cancel")}</Button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, marginTop: "auto" }}>
          <Button variant="primary" style={actionStyle} onClick={() => onOpen(ch.id)}>{translateUi("Open sheet")}</Button>
          <details
            ref={actionsRef}
            style={{ position: "relative", display: "grid" }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && event.currentTarget.open) {
                event.stopPropagation();
                closeActions();
              }
            }}
          >
            <summary
              aria-label={translateUi("Character actions")}
              title={translateUi("Character actions")}
              style={{ listStyle: "none", display: "grid", placeItems: "center", minWidth: 36, minHeight: 36, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-ctrl)", cursor: "pointer" }}
            >
              <span aria-hidden="true">⋯</span>
            </summary>
            <div style={{ position: "absolute", insetInlineEnd: 0, top: "calc(100% + 4px)", zIndex: 2, minWidth: 150, display: "grid", gap: 4, padding: 5, background: C.panelBg, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-ctrl)", boxShadow: "0 8px 24px rgba(0,0,0,0.35)" }}>
              <Button variant="ghost" style={menuActionStyle} onClick={() => { closeActions(); navigate(`/characters/${ch.id}/edit`); }}>{translateUi("Edit")}</Button>
              <Button variant="ghost" style={menuActionStyle} title={translateUi("Export character")} disabled={exporting} onClick={() => { closeActions(); void handleExport(); }}>{translateUi("Export character")}</Button>
              <Button variant="ghost" style={menuActionStyle} onClick={() => { closeActions(); void setActive(!ch.isActive); }}>{ch.isActive ? translateUi("Archive") : translateUi("Restore")}</Button>
              <Button variant="ghost" style={{ ...menuActionStyle, color: C.red }} onClick={() => { closeActions(); setConfirmDelete(true); }}>{translateUi("Delete")}</Button>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
