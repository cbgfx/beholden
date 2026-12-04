import type React from "react";
import type { InventoryContainer, InventoryItem, ItemSummaryRow } from "@/views/character/inventory/CharacterInventory";
import { isArmorItem, isWearableItem, isWeaponItem, normalizeInventoryItemLookupName, singularizeInventoryLookupName } from "@/views/character/inventory/CharacterInventory";

export { singularizeInventoryLookupName };

export const INVENTORY_PICKER_ROW_HEIGHT = 52;
export const DEFAULT_CONTAINER_ID = "backpack-default";
export const PARTY_STASH_CONTAINER_ID = "party-stash";

/**
 * The inventory without one item. Anything that pointed at it - a bow linked to the arrows being
 * removed - goes back to unlinked, rather than keeping a link to an item that is no longer there.
 * Every path that takes an item off the sheet goes through here, so none of them forgets.
 */
export function inventoryWithout(items: InventoryItem[], id: string): InventoryItem[] {
  return items
    .filter((item) => item.id !== id)
    .map((item) => (item.linkedAmmoId === id ? { ...item, linkedAmmoId: null } : item));
}

export { uid } from "@beholden/shared/domain/localId";

export function matchInventorySummary(item: InventoryItem, itemIndex: ItemSummaryRow[]): ItemSummaryRow | null {
  if (item.source === "custom") return null;
  if (item.itemRuleset) itemIndex = itemIndex.filter(row => !row.ruleset || row.ruleset === item.itemRuleset);
  if (item.itemId) return itemIndex.find((row) => row.id === item.itemId) ?? null;
  const normalized = normalizeInventoryItemLookupName(item.name);
  const singularNormalized = normalizeInventoryItemLookupName(singularizeInventoryLookupName(item.name));
  return itemIndex.find((row) => normalizeInventoryItemLookupName(row.name) === normalized)
    ?? itemIndex.find((row) => normalizeInventoryItemLookupName(row.name) === singularNormalized)
    ?? null;
}

// Default names for player-created containers. Callers with access to a `t` function should pass
// translated labels; the English fallbacks below only apply when no labels are supplied (e.g. in
// tests), so behavior for existing callers stays unchanged unless they opt in.
export interface ContainerNameLabels {
  backpack: string;
  container: string;
}

const DEFAULT_CONTAINER_LABELS: ContainerNameLabels = { backpack: "Backpack", container: "Container" };

function defaultContainer(labels: ContainerNameLabels = DEFAULT_CONTAINER_LABELS): InventoryContainer {
  return { id: DEFAULT_CONTAINER_ID, name: labels.backpack, ignoreWeight: false };
}

export function normalizeContainers(
  containers: InventoryContainer[] | null | undefined,
  items?: InventoryItem[],
  labels: ContainerNameLabels = DEFAULT_CONTAINER_LABELS,
): InventoryContainer[] {
  const list = Array.isArray(containers) ? containers.filter(Boolean) : [];
  const referencedIds = new Set((items ?? []).map((item) => item.containerId).filter(Boolean));
  // Older compendium data incorrectly marked Waterskin as a container. Heal at
  // most one empty generated section per uncontained compendium Waterskin item;
  // a merely empty user-created container named Waterskin must survive.
  let legacyWaterskinsToHeal = (items ?? []).filter((item) => (
    !item.containerId
    && (item.itemId === "i_waterskin"
      || (item.source === "compendium" && /^waterskin$/i.test(String(item.name ?? "").trim())))
  )).length;
  const healed = items ? list.filter((container) => {
    const isLegacyCandidate = legacyWaterskinsToHeal > 0
      && container.id !== DEFAULT_CONTAINER_ID
      && /^waterskin$/i.test(String(container.name ?? "").trim())
      && !referencedIds.has(container.id);
    if (isLegacyCandidate) legacyWaterskinsToHeal -= 1;
    return !isLegacyCandidate;
  }) : list;
  const hasDefault = healed.some((container) => container.id === DEFAULT_CONTAINER_ID);
  const next = hasDefault ? healed : [defaultContainer(labels), ...healed];
  return next.map((container) => ({
    id: container.id,
    name: String(container.name ?? "").trim() || (container.id === DEFAULT_CONTAINER_ID ? labels.backpack : labels.container),
    ignoreWeight: Boolean(container.ignoreWeight),
  }));
}

export const subLabelStyle: React.CSSProperties = {
  fontSize: "var(--fs-tiny)",
  fontWeight: 700,
  color: "var(--c-muted)",
  textTransform: "uppercase",
  letterSpacing: "0.07em",
  marginBottom: 6,
};

export const inputStyle: React.CSSProperties = {
  flex: 1,
  background: "rgba(255,255,255,0.07)",
  border: "1px solid rgba(255,255,255,0.16)",
  borderRadius: 7,
  padding: "6px 10px",
  color: "var(--c-text)",
  fontSize: "var(--fs-subtitle)",
  outline: "none",
};


export function inferStackKey(item: Pick<InventoryItem, "name" | "itemId" | "itemRuleset" | "type">): string {
  const itemId = String(item.itemId ?? "").trim();
  if (itemId) return `id:${item.itemRuleset ?? ""}:${itemId.toLowerCase()}`;
  const normalizedName = normalizeInventoryItemLookupName(singularizeInventoryLookupName(item.name));
  const normalizedType = String(item.type ?? "").trim().toLowerCase();
  return `name:${normalizedName}|type:${normalizedType}`;
}

export function isStackableItem(item: InventoryItem): boolean {
  return !isWeaponItem(item) && !isArmorItem(item) && !isWearableItem(item);
}

export function mergeStackedInventoryItem(existing: InventoryItem, incoming: InventoryItem): InventoryItem {
  return {
    ...existing,
    quantity: Math.max(1, existing.quantity) + Math.max(1, incoming.quantity),
    source: existing.source ?? incoming.source,
    itemId: existing.itemId ?? incoming.itemId,
    itemRuleset: existing.itemRuleset ?? incoming.itemRuleset,
    rarity: existing.rarity ?? incoming.rarity ?? null,
    type: existing.type ?? incoming.type ?? null,
    weight: existing.weight ?? incoming.weight ?? null,
    description: existing.description ?? incoming.description,
    notes: existing.notes ?? incoming.notes,
  };
}
