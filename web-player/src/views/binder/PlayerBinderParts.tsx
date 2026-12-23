import { BinderLifeStatus } from "@beholden/shared/ui/BinderLifeStatus";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { GameIcon } from "@/icons/GameIcon";
import { C } from "@/lib/theme";
import { resolveAssetUrl } from "@/services/api";
import type { Mortal, PublicRecord } from "./playerBinderTypes";

export function versionedPortraitUrl(imageUrl: string, updatedAt: number | null) {
  const base = resolveAssetUrl(imageUrl) ?? imageUrl;
  return `${base}${updatedAt ? `${base.includes("?") ? "&" : "?"}v=${updatedAt}` : ""}`;
}

export function portraitSrc(mortal: Mortal) {
  if (!mortal.imageUrl) return null;
  return versionedPortraitUrl(mortal.imageUrl, mortal.imageUpdatedAt);
}

export function StatusPill({ status }: { status: string | null }) {
  const t = useUiTranslation("playerUi");
  return <BinderLifeStatus status={status} translate={t} theme={{ ...C, red: "#ff5c65", green: "#5bd36b" }} style={{ padding: "2px 9px", borderRadius: 6, fontWeight: 850 }} />;
}

export function PublicPlaceIcon({ record, size = 22 }: { record: PublicRecord; size?: number }) {
  if (record.icon) return <GameIcon icon={record.icon} size={size}/>;
  if (record.type === "continent") return <GameIcon icon="game-icons:antarctica" size={size}/>;
  if (record.type === "country") return <GameIcon icon="game-icons:flying-flag" size={size}/>;
  if (record.type === "location") return <GameIcon icon="game-icons:village" size={size}/>;
  return <GameIcon icon="game-icons:targeted" size={size}/>;
}
