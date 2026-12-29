import { useGameIconCatalog } from "./LocalIcon";

const GAME_ICONS_PREFIX = "game-icons";

export function useGameIconNames(): string[] | null {
  return useGameIconCatalog()?.names ?? null;
}

export function toGameIconId(name: string): `game-icons:${string}` {
  return `${GAME_ICONS_PREFIX}:${name}`;
}
export function trimGameIconPrefix(iconId: string): string {
  return iconId.startsWith(`${GAME_ICONS_PREFIX}:`)
    ? iconId.slice(GAME_ICONS_PREFIX.length + 1)
    : iconId;
}
export function normalizeIconSearchText(raw: string): string {
  return trimGameIconPrefix(raw).toLowerCase().replace(/[-_]+/g, " ").trim();
}
