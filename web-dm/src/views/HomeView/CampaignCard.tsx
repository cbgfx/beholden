import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React, { useRef, useState } from "react";
import { theme } from "@/theme/theme";
import { Button } from "@/ui/Button";
import { IconPencil, IconTrash, IconDownload, IconCamera, IconPlayers } from "@/icons";
import { api, resolveAssetUrl } from "@/services/api";
import { imageUploadForm } from "@beholden/shared/api/imageUpload";
import { copyText } from "@beholden/shared/ui/copyText";
import { RowMenu } from "@/ui/RowMenu";
import { RulesetTag } from "@/ui/RulesetTag";

export type CampaignSummary = {
  id: string;
  name: string;
  updatedAt?: number;
  playerCount?: number;
  imageUrl?: string | null;
  isActive: boolean;
  ruleset: "5e" | "5.5e";
};

type Props = {
  campaign: CampaignSummary;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => Promise<void> | void;
};

const card: React.CSSProperties = {
  background: theme.colors.panelBg,
  border: `1px solid ${theme.colors.panelBorder}`,
  borderRadius: theme.radius.panel,
  display: "grid",
  gridTemplateRows: "112px 1fr auto",
  boxShadow: "0 4px 28px rgba(0,0,0,0.4)",
  transition: "border-color 0.15s, box-shadow 0.15s",
};

const cardBody: React.CSSProperties = {
  padding: "11px 14px 8px",
  display: "grid",
  gap: 5,
};

const cardFooter: React.CSSProperties = {
  padding: "0 10px 10px",
  display: "flex",
  gap: 8,
  alignItems: "center",
};

export function CampaignCard({ campaign: c, onOpen, onEdit, onDelete, onRefresh }: Props) {
  const translateUi = useUiTranslation("dmUi");
  const [hovered, setHovered] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const imageInputRef = useRef<HTMLInputElement>(null);

  const initials = c.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

  const hasImage = Boolean(c.imageUrl);
  const imageUrl = resolveAssetUrl(c.imageUrl);

  async function handleImageSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const fd = await imageUploadForm(file);
      await api<unknown>(`/api/campaigns/${c.id}/image`, { method: "POST", body: fd });
      await onRefresh();
    } catch (err) {
      console.error("Image upload failed:", err);
    }
  }

  async function handleRemoveImage(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await api<unknown>(`/api/campaigns/${c.id}/image`, { method: "DELETE" });
    } catch (err) {
      console.error("Image delete failed:", err);
    }
    await onRefresh();
  }

  async function exportCampaign() {
    const data = await api<unknown>(`/api/campaigns/${c.id}/export`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${c.name ?? c.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={card}>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={handleImageSelected}
        style={{ display: "none" }}
      />

      {/* ── Banner ── */}
      <div
        style={{
          position: "relative",
          height: 112,
          borderRadius: `${theme.radius.panel}px ${theme.radius.panel}px 0 0`,
          overflow: "hidden",
          borderBottom: `1px solid ${theme.colors.panelBorder}`,
          cursor: "pointer",
          background: hasImage
            ? "#000"
            : "linear-gradient(135deg, rgba(240,165,0,0.20) 0%, rgba(240,165,0,0.05) 100%)",
        }}
        onClick={() => imageInputRef.current?.click()}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        title={translateUi("Click to set banner image")}
      >
        {imageUrl && (
          <img
            src={imageUrl}
            alt=""
            style={{
              position: "absolute",
              top: 0, left: 0,
              width: "100%", height: "100%",
              objectFit: "cover",
              display: "block",
              opacity: hovered ? 0.7 : 1,
              transition: "opacity 0.15s",
            }}
          />
        )}

        {!hasImage && (
          <span
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 40,
              fontWeight: 900,
              color: "rgba(240,165,0,0.22)",
              letterSpacing: 4,
              userSelect: "none",
            }}
          >
            {initials}
          </span>
        )}

        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            color: hovered ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.25)",
            fontSize: "var(--fs-subtitle)",
            fontWeight: 600,
            transition: "color 0.15s",
            pointerEvents: "none",
          }}
        >
          <IconCamera size={20} />
          {hovered ? (hasImage ? "Change image" : "Add image") : null}
        </div>

        {hasImage && hovered && (
          <button
            onClick={handleRemoveImage}
            title={translateUi("Remove banner image")}
            style={{
              position: "absolute",
              top: 10, right: 10,
              width: 28, height: 28,
              borderRadius: 7,
              border: "1px solid rgba(255,93,93,0.55)",
              background: "rgba(0,0,0,0.7)",
              color: theme.colors.red,
              cursor: "pointer",
              display: "grid",
              placeItems: "center",
              fontSize: "var(--fs-title)",
              lineHeight: 1,
              zIndex: 10,
            }}
          >
            ×
          </button>
        )}
      </div>

      {/* ── Body ── */}
      <div style={cardBody}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <div style={{ fontSize: "var(--fs-title)", fontWeight: 800, color: theme.colors.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", letterSpacing: -0.3 }}>
            {c.name}
          </div>
          <RulesetTag ruleset={c.ruleset} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          {c.playerCount !== undefined && (
            <div style={{ fontSize: "var(--fs-medium)", color: theme.colors.muted, display: "flex", alignItems: "center", gap: 6 }}>
              <IconPlayers size={16} />
              {c.playerCount === 1 ? translateUi("1 Player") : translateUi("{{value1}} Players", { value1: c.playerCount })}
            </div>
          )}
        </div>
        {copyStatus && <small role="status" style={{ color: theme.colors.muted }}>{copyStatus}</small>}
      </div>

      {/* ── Footer ── */}
      <div style={cardFooter}>
        <Button onClick={onOpen} title={translateUi("Open campaign")} style={{ flex: 1, minWidth: 0 }}>
          {translateUi("Open")}
        </Button>
        <RowMenu items={[
          { label: translateUi("Copy ID"), onClick: () => void copyText(c.id).then(copied => setCopyStatus(translateUi(copied ? "ID copied" : "Could not copy ID"))) },
          { label: translateUi("Export campaign"), icon: <IconDownload size={17} />, onClick: () => void exportCampaign() },
          { label: translateUi("Rename campaign"), icon: <IconPencil size={16} />, onClick: onEdit },
          { label: translateUi("Delete campaign"), icon: <IconTrash size={16} />, danger: true, onClick: onDelete },
        ]} />
      </div>
    </div>
  );
}
