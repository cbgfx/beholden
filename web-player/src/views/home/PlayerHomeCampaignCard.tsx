import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { C, withAlpha } from "@/lib/theme";
import { api, jsonInit, resolveAssetUrl } from "@/services/api";
import { IconPlayers } from "@/icons";
import { Select } from "@/ui/Select";
import { Button } from "@/ui/Button";
import type { Campaign, UserCharacter } from "./PlayerHomeUtils";
import { useUiTranslation } from "@beholden/shared/i18n";

export function CampaignCard({ campaign: c, characters, onOpen, onAssigned }: {
  campaign: Campaign;
  characters: UserCharacter[];
  onOpen: (id: string) => void;
  onAssigned: () => Promise<void>;
}) {
  const t = useUiTranslation("playerUi");
  const navigate = useNavigate();
  const [isHovered, setIsHovered] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedCharId, setSelectedCharId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const accent = c.color ?? C.colorGold;

  const assignedChars = characters.filter((ch) =>
    ch.campaigns.some((cc) => cc.campaignId === c.id)
  );
  const unassignedChars = characters.filter((ch) =>
    !ch.campaigns.some((cc) => cc.campaignId === c.id)
  );

  async function handleAssign() {
    if (!selectedCharId) return;
    setAssigning(true);
    try {
      await api(`/api/me/characters/${selectedCharId}/assign`, jsonInit("POST", { campaignIds: [c.id] }));
      await onAssigned();
      setAssignOpen(false);
      setSelectedCharId("");
    } catch (err) {
      console.error(err);
    } finally {
      setAssigning(false);
    }
  }

  const initials = c.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
      background: C.panelBg,
      border: `1px solid ${isHovered ? `color-mix(in srgb, ${accent} 40%, transparent)` : C.panelBorder}`,
      borderRadius: "var(--radius-panel)",
      overflow: "hidden",
      display: "grid",
      gridTemplateRows: "160px 1fr auto",
      transition: "border-color 180ms ease",
    }}>
      {/* Banner */}
      <div
        style={{
          position: "relative", height: 160, overflow: "hidden",
          borderBottom: `1px solid ${C.panelBorder}`,
          background: c.imageUrl ? "#000" : withAlpha(accent, 0.1),
          cursor: "default",
        }}
      >
        {c.imageUrl
          ? <img src={resolveAssetUrl(c.imageUrl) ?? undefined} alt="" style={{
              position: "absolute", top: 0, left: 0,
              width: "100%", height: "100%", objectFit: "cover", display: "block",
              opacity: isHovered ? 0.9 : 1,
              transition: "opacity 200ms ease",
            }} />
          : <span style={{
              position: "absolute", inset: 0,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 52, fontWeight: 900,
              color: withAlpha(accent, 0.35), letterSpacing: 4, userSelect: "none",
            }}>{initials}</span>
        }
      </div>

      {/* Body */}
      <div style={{ padding: "14px 16px 8px", display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: "var(--fs-title)", fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {c.name}
        </div>
        <div style={{ fontSize: "var(--fs-subtitle)", color: C.muted, display: "flex", alignItems: "center", gap: 6 }}>
          <IconPlayers size={16} />
          {t(c.playerCount === 1 ? "{{count}} player" : "{{count}} players", { count: c.playerCount })}
        </div>

        {/* Assigned characters */}
        {assignedChars.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 2 }}>
            {assignedChars.map((ch) => (
              <span key={ch.id} style={{
                fontSize: "var(--fs-small)", padding: "2px 8px", borderRadius: 20,
                background: `${ch.color ?? C.accentHl}22`,
                border: `1px solid ${ch.color ?? C.accentHl}55`,
                color: ch.color ?? C.accentHl, fontWeight: 600,
              }}>
                {ch.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      {assignOpen ? (
        <div style={{ padding: "0 12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          {unassignedChars.length > 0 ? (
            <>
              <Select
                value={selectedCharId}
                onChange={(e) => setSelectedCharId(e.target.value)}
                style={{ width: "100%" }}
                autoFocus
              >
                <option value="">{t("Choose a character")}</option>
                {unassignedChars.map((ch) => (
                  <option key={ch.id} value={ch.id}>{ch.name}</option>
                ))}
              </Select>
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  variant="primary"
                  disabled={!selectedCharId || assigning}
                  style={{ flex: 1 }}
                  onClick={() => void handleAssign()}
                >
                  {assigning ? t("Assigning...") : t("Assign")}
                </Button>
                <Button
                  variant="ghost"
                  style={{ flexShrink: 0 }}
                  onClick={() => { setAssignOpen(false); setSelectedCharId(""); }}
                >
                  {t("Cancel")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <span style={{ fontSize: "var(--fs-small)", color: C.muted }}>{t("All your characters are already assigned.")}</span>
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  variant="ghost"
                  style={{ flex: 1 }}
                  onClick={() => navigate(`/characters/new?campaign=${c.id}`)}
                >
                  {t("Create new character")}
                </Button>
                <Button
                  variant="ghost"
                  style={{ flexShrink: 0 }}
                  onClick={() => setAssignOpen(false)}
                >
                  {t("Cancel")}
                </Button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div style={{ padding: "0 12px 14px", display: "flex", gap: 8 }}>
          <Button
            variant="primary"
            style={{ flex: 1 }}
            onClick={() => onOpen(c.id)}
          >
            {t("Open")}
          </Button>
          <Button
            variant="ghost"
            style={{ flexShrink: 0 }}
            onClick={() => setAssignOpen(true)}
          >
            {"+ "}{t("Assign")}
          </Button>
        </div>
      )}
    </div>
  );
}
