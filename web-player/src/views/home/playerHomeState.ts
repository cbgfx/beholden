const LS_KEY = "beholden:lastOpened";

export function readLastOpened(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? "{}"); } catch { return {}; }
}

export function touchLastOpened(id: string) {
  const map = readLastOpened();
  map[id] = Date.now();
  localStorage.setItem(LS_KEY, JSON.stringify(map));
}

export interface Campaign {
  id: string;
  name: string;
  color?: string | null;
  updatedAt: number;
  playerCount: number;
  imageUrl: string | null;
}

export interface CharacterCampaign {
  id: string;
  campaignId: string;
  campaignName: string;
  playerId: string | null;
}

export interface UserCharacter {
  id: string;
  name: string;
  playerName: string;
  ruleset?: "5e" | "5.5e";
  className: string;
  species: string;
  level: number;
  hpMax: number;
  hpCurrent: number;
  /** The maximum the app worked out from items and feats, sent with the character. */
  derivedHpMax?: number | null;
  characterData?: Record<string, unknown> | null;
  ac: number;
  color: string | null;
  imageUrl: string | null;
  isActive: boolean;
  campaigns: CharacterCampaign[];
}

export function readLastCharacter(): { id: string; name: string } | null {
  try {
    const raw = localStorage.getItem("beholden:lastCharacter");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === "string" && typeof parsed.name === "string") return parsed;
  } catch {}
  return null;
}
