import { imageUploadForm } from "@beholden/shared/api/imageUpload";
import { useUiMessages, useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/services/api";
import { createMyCharacter, fetchMyCharacters } from "@/services/actorApi";
import { C, withAlpha } from "@/lib/theme";
import { IconCampaign, IconImport, IconPlayers } from "@/icons";
import { Button } from "@/ui/Button";
import {
  readLastCharacter,
  readLastOpened,
  touchLastOpened,
  type Campaign,
  type UserCharacter,
} from "./playerHomeState";
import { CharacterRow } from "./PlayerHomeCharacterRow";
import { CampaignCard } from "./PlayerHomeCampaignCard";

export function PlayerHomeView() {
  // Reselecting a file creates a new File object; its contents identify a retry.
  const pendingImports = useRef(new Map<string, { token: string; id?: string }>());
  const importInFlight = useRef(false);
  const translateMessage = useUiMessages("playerUi");
  const translateUi = useUiTranslation("playerUi");
  const navigate = useNavigate();
  const importFileRef = useRef<HTMLInputElement>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [characters, setCharacters] = useState<UserCharacter[]>([]);
  const [loading, setLoading] = useState(true);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [lastOpened, setLastOpened] = useState<Record<string, number>>(readLastOpened);
  const [characterTab, setCharacterTab] = useState<"active" | "archived">("active");

  const reload = useCallback(() => {
    return Promise.all([
      api<Campaign[]>("/api/me/campaigns"),
      fetchMyCharacters(),
    ]).then(([camps, chars]) => {
      setCampaigns(camps);
      setCharacters(chars as UserCharacter[]);
    });
  }, []);

  useEffect(() => {
    reload()
      .catch((e) => setError(e instanceof Error ? e.message : translateMessage("Failed to load")))
      .finally(() => setLoading(false));
  }, [reload, translateMessage]);

  function openCharacter(id: string) {
    touchLastOpened(id);
    setLastOpened(readLastOpened());
    navigate(`/characters/${id}`);
  }

  function openCampaign(id: string) {
    touchLastOpened(id);
    setLastOpened(readLastOpened());
    navigate(`/campaigns/${id}`);
  }

  const lastCharacterId = readLastCharacter()?.id;
  const sortedCharacters = useMemo(() =>
    characters
      .filter((character) => character.isActive === (characterTab === "active"))
      .sort((a, b) => (characterTab === "active" ? Number(b.id === lastCharacterId) - Number(a.id === lastCharacterId) : 0)
        || (lastOpened[b.id] ?? 0) - (lastOpened[a.id] ?? 0)),
  [characters, characterTab, lastOpened, lastCharacterId]);
  const showEmptyCreate = !loading && !error && characterTab === "active" && sortedCharacters.length === 0;

  const sortedCampaigns = useMemo(() =>
    [...campaigns].sort((a, b) => (lastOpened[b.id] ?? 0) - (lastOpened[a.id] ?? 0)),
  [campaigns, lastOpened]);

  async function handleImportSelected(file?: File | null) {
    if (!file || importInFlight.current) return;
    importInFlight.current = true;
    let attempt: { token: string; id?: string } | undefined;
    setImporting(true);
    setImportMsg("");
    setError(null);
    try {
      const [text, { buildCharacterCreatePayload }, { validateCharacterExportPortrait }] = await Promise.all([
        file.text(),
        import("./PlayerHomeUtils"),
        import("./characterPortraitTransfer"),
      ]);
      const cleanText = text.replace(/^﻿/, "");
      const parsed = JSON.parse(cleanText) as unknown;
      const payload = buildCharacterCreatePayload(parsed);
      const portrait = await validateCharacterExportPortrait(parsed);
      attempt = pendingImports.current.get(cleanText) ?? { token: globalThis.crypto?.randomUUID?.() ?? `import-${Date.now()}-${Math.random().toString(36).slice(2)}` };
      pendingImports.current.set(cleanText, attempt);
      if (!attempt.id) attempt.id = (await createMyCharacter({ ...payload, creationToken: attempt.token })).id;
      if (portrait) await api(`/api/me/characters/${attempt.id}/image`, { method: "POST", body: await imageUploadForm(portrait) });
      await reload();
      pendingImports.current.delete(cleanText);
      setImportFile(null);
      setImportMsg("Character imported.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to import character.";
      const explanation = attempt?.id ? `Character imported, but its portrait or list refresh failed. Retry this file to finish without creating another character: ${message}` : `Import failed: ${message}`;
      setError(explanation);
      setImportMsg(explanation);
    } finally {
      importInFlight.current = false;
      setImporting(false);
    }
  }

  return (
    <div style={{ height: "100%", background: C.bg, color: C.text, overflowY: "auto" }}>
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "32px 24px" }}>
        <input
          ref={importFileRef}
          type="file"
          accept="application/json,.json"
          onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
          style={{ display: "none" }}
        />

        {/* ── My Characters ── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: "var(--fs-hero)", fontWeight: 800, display: "flex", alignItems: "center", gap: 12 }}>
            <IconPlayers size={38} />
            {translateUi("My Characters")}
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {importFile && <button
              type="button"
              style={{
                padding: "7px 14px",
                borderRadius: "var(--radius-ctrl)",
                border: `1px solid ${withAlpha(C.colorGold, 0.35)}`,
                background: "rgba(255,255,255,0.02)",
                color: importFile ? C.text : C.muted,
                fontSize: "var(--fs-subtitle)",
                cursor: "pointer",
                whiteSpace: "nowrap",
                overflow: "hidden",
                maxWidth: 220,
                textOverflow: "ellipsis",
                display: "inline-block",
              }}
              title={importFile.name}
              onClick={() => importFileRef.current?.click()}
            >
              {importFile.name}
            </button>}
            <Button
              variant="ghost"
              title={translateUi(importFile ? "Import selected character file" : "Choose a character JSON file")}
              aria-label={translateUi(importFile ? "Import selected character file" : "Choose a character JSON file")}
              disabled={importing}
              onClick={() => importFile ? void handleImportSelected(importFile) : importFileRef.current?.click()}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <IconImport size={14} />
                {importing ? translateUi("Importing...") : translateUi("Import")}
              </span>
            </Button>
            {!showEmptyCreate && <Button variant="primary" onClick={() => navigate("/characters/new")}>
              {translateUi("Create character")}
            </Button>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 12, margin: "-6px 0 14px", fontSize: "var(--fs-small)" }}>
          {(["active", "archived"] as const).map((tab) => (
            <a
              key={tab}
              href={`#characters-${tab}`}
              onClick={(event) => {
                event.preventDefault();
                setCharacterTab(tab);
              }}
              style={{
                color: characterTab === tab ? C.text : C.muted,
                textDecoration: characterTab === tab ? "underline" : "none",
                textUnderlineOffset: 3,
              }}
            >
              {tab === "active" ? translateUi("Active") : translateUi("Archived")} ({characters.filter((character) => character.isActive === (tab === "active")).length})
            </a>
          ))}
        </div>

        {loading && <p style={{ color: C.muted }}>{translateUi("Loading…")}</p>}
        {error && <p style={{ color: C.red }}>{error}</p>}
        {!error && importMsg && <p style={{ color: C.muted }}>{importMsg}</p>}

        {showEmptyCreate && (
          <div style={{ padding: 20, border: `1px solid ${C.panelBorder}`, borderRadius: "var(--radius-panel)", background: C.panelBg }}>
            <p style={{ margin: "0 0 12px", color: C.muted }}>{translateUi("No active characters.")}</p>
            <Button variant="primary" onClick={() => navigate("/characters/new")}>{translateUi("Create character")}</Button>
          </div>
        )}
        {!loading && !error && characterTab === "archived" && sortedCharacters.length === 0 && (
          <p style={{ color: C.muted }}>{translateUi("No archived characters.")}</p>
        )}

        {!loading && sortedCharacters.length > 0 && (
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: 14,
            marginBottom: 40,
          }}>
            {sortedCharacters.map((ch) => (
              <CharacterRow
                key={ch.id}
                ch={ch}
                onOpen={openCharacter}
                onRefresh={reload}
                onError={(message) => setError(message)}
              />
            ))}
          </div>
        )}

        {/* ── Your Campaigns ── */}
        {!loading && campaigns.length > 0 && (
          <>
            <h2 style={{ margin: "0 0 20px", fontSize: "var(--fs-hero)", fontWeight: 800, display: "flex", alignItems: "center", gap: 12 }}>
              <IconCampaign size={38} />
              {translateUi("My Campaigns")}
            </h2>
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
              gap: 18,
            }}>
              {sortedCampaigns.map((c) => (
                <CampaignCard
                  key={c.id}
                  campaign={c}
                  characters={characters}
                  onOpen={openCampaign}
                  onAssigned={reload}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
