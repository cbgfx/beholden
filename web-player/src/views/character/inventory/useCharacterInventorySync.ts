import { useEffect, useState } from "react";
import { currentItemUsesMaximum } from "@beholden/shared/domain/longRest";
import { api } from "@/services/api";
import { usePartyInventorySync } from "./usePartyInventorySync";
import {
  getEquipState,
  initializeItemUsesMaximum,
  isCurrencyItem,
  mergeCatalogItem,

  type CompendiumItemDetail,
  type InventoryContainer,
  type InventoryItem,
  type ItemSummaryRow,
} from "@/views/character/inventory/CharacterInventory";
import {
  matchInventorySummary,
  normalizeContainers,
} from "@/views/character/inventory/CharacterInventoryPanelHelpers";


type CatalogRow = ItemSummaryRow & { text?: string[] | null };
type Ruleset = "5e" | "5.5e";

/** A sheet may hold items from both catalogs; an ID alone is not a catalog identity. */
type CatalogIdentity = Pick<InventoryItem, "name" | "itemId" | "itemRuleset" | "source">;
async function readInventoryCatalog(items: CatalogIdentity[], fallbackRuleset?: Ruleset, includeText = false): Promise<CatalogRow[]> {
  const groups = new Map<Ruleset | undefined, { ids: Set<string>; names: Set<string> }>();
  for (const item of items) {
    const ruleset = item.itemRuleset ?? fallbackRuleset;
    const id = String(item.itemId ?? "").trim();
    const name = !includeText && !id && item.source !== "custom" && !isCurrencyItem(item) ? item.name.trim() : "";
    if (!id && !name) continue;
    let group = groups.get(ruleset);
    if (!group) { group = { ids: new Set(), names: new Set() }; groups.set(ruleset, group); }
    if (id) group.ids.add(id);
    if (name) group.names.add(name);
  }
  const results = await Promise.all([...groups].flatMap(([ruleset, group]) => {
    // Inventory accepts 5,000 entries; each catalog lookup accepts at most 250.
    const ids = [...group.ids].sort(), names = [...group.names].sort();
    return Array.from({ length: Math.ceil(Math.max(ids.length, names.length) / 250) }, async (_, batch) => {
      const result = await api<{ rows: CatalogRow[] }>("/api/compendium/items/lookup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ids.slice(batch * 250, (batch + 1) * 250), names: names.slice(batch * 250, (batch + 1) * 250), ruleset, ...(includeText ? { includeText: true } : {}) }),
      });
      return (Array.isArray(result?.rows) ? result.rows : []).map(row => ({ ...row, ruleset: row.ruleset ?? ruleset }));
    });
  }));
  return results.flat();
}


export interface InventoryPersistencePayload {
  inventory: InventoryItem[];
  inventoryContainers: InventoryContainer[];
}

export function useCharacterInventorySync({
  inventory,
  inventoryContainers,
  campaignId,
  ruleset,
}: {
  inventory: InventoryItem[] | undefined;
  inventoryContainers: InventoryContainer[] | undefined;
  campaignId?: string | null;
  ruleset?: Ruleset;
}) {
  const [items, setItems] = useState<InventoryItem[]>(() =>
    (inventory ?? []).map((item) => ({ ...item, equipState: getEquipState(item), properties: item.properties ?? [] }))
  );
  const [containers, setContainers] = useState(() => normalizeContainers(inventoryContainers));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [itemIndex, setItemIndex] = useState<ItemSummaryRow[]>([]);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [collapsedContainerIds, setCollapsedContainerIds] = useState<string[]>([]);
  const [expandedDetail, setExpandedDetail] = useState<CompendiumItemDetail | null>(null);
  const [expandedBusy, setExpandedBusy] = useState(false);
  const [expandedDetailCache, setExpandedDetailCache] = useState<Record<string, CompendiumItemDetail>>({});
  const [itemEditMode, setItemEditMode] = useState(false);
  // Set when a save is rejected because the stored inventory changed under us
  // (another device, or a DM treasure award). Cleared by the next clean save.
  const [conflict, setConflict] = useState<string | null>(null);
  const { partyStashItems, setPartyStashItems, partyCapacityLbs, partyCurrency, savePartyCurrency } = usePartyInventorySync(campaignId);
  // Quantities, equipment state and charges do not change the catalog request.
  const catalogIdentity = JSON.stringify(items.map(item => ({
    itemId: item.itemId, itemRuleset: item.itemRuleset,
    name: item.itemId ? "" : item.name, source: item.source,
  })));

  useEffect(() => {
    setItems((inventory ?? []).map((item) => ({
      ...item,
      equipState: getEquipState(item),
      properties: item.properties ?? [],
    })));
  }, [inventory]);
  useEffect(() => {
    const normalized = normalizeContainers(inventoryContainers);
    setContainers(normalized);
    // Normalize for display. Persist with the next explicit inventory change;
    // opening Gear must not race another background enrichment write.
  }, [inventory, inventoryContainers]);

  useEffect(() => {
    let active = true;
    void readInventoryCatalog(JSON.parse(catalogIdentity) as CatalogIdentity[], ruleset)
      .then(rows => { if (active) setItemIndex(rows); })
      .catch(() => { if (active) setItemIndex([]); });
    return () => { active = false; };
  }, [catalogIdentity, ruleset]);

  useEffect(() => {
    if (itemIndex.length === 0) return;
    setItems((previous) => {
      let changed = false;
      const next = previous.map((item) => {
        const summary = matchInventorySummary(item, itemIndex);
        if (!summary) return item;
        const resolvedUses = summary.uses ?? null;
        const chargesMax = currentItemUsesMaximum(resolvedUses, item.chargesMax);
        const patched = mergeCatalogItem(item, { ...summary, uses: resolvedUses }, chargesMax);
        if (JSON.stringify(patched) !== JSON.stringify(item)) {
          changed = true;
          return patched;
        }
        return item;
      });
      return changed ? next : previous;
    });
  }, [itemIndex]);

  useEffect(() => {
    const missingDescriptions = items.filter(
      (item) => item.itemId && item.source !== "custom" && !String(item.description ?? "").trim()
    );
    if (missingDescriptions.length === 0) return;
    let active = true;
    void (async () => {
      try {
        const rows = await readInventoryCatalog(missingDescriptions, ruleset, true);
        if (!active) return;
        const details = new Map(
          rows.map((row) => [`${row.ruleset ?? ""}:${row.id}`, { description: Array.isArray(row.text) ? row.text.join("\n\n").trim() : "", uses: row.uses ?? null, spells: row.spells ?? null, spellcasting: row.spellcasting ?? null, spellTemplate: row.spellTemplate ?? null, ammo: row.ammo ?? null, weaponAmmo: row.weaponAmmo ?? null, usage: row.usage ?? null }]),
        );
        const updated = items.map((item) => {
          const detail = details.get(`${item.itemRuleset ?? ruleset ?? ""}:${item.itemId ?? ""}`);
          if (!detail?.description) return item;
          const uses = item.uses ?? detail.uses;
          const chargesMax = item.chargesMax ?? initializeItemUsesMaximum(uses);
          return { ...item, description: detail.description, uses, spells: item.spells ?? detail.spells, spellcasting: item.spellcasting ?? detail.spellcasting, spellTemplate: item.spellTemplate ?? detail.spellTemplate, ammo: item.ammo ?? detail.ammo, weaponAmmo: item.weaponAmmo ?? detail.weaponAmmo, usage: item.usage ?? detail.usage, chargesMax, charges: item.charges ?? chargesMax };
        });
        if (!updated.some((item, index) => item !== items[index])) return;
        if (active) setItems(updated);
      } catch {
        // Inventory remains usable without enriched descriptions.
      }
    })();
    return () => { active = false; };
  }, [items, ruleset]);

  useEffect(() => {
    if (!expandedItemId) {
      setExpandedDetail(null);
      setExpandedBusy(false);
      setItemEditMode(false);
      return;
    }
    const item = items.find((entry) => entry.id === expandedItemId);
    if (!item) return;
    const summary = matchInventorySummary(item, itemIndex);
    if (!summary) {
      setExpandedDetail(null);
      setExpandedBusy(false);
      return;
    }
    const detailRuleset = item.itemRuleset ?? summary.ruleset ?? ruleset;
    const cacheKey = `${detailRuleset ?? ""}:${summary.id}`;
    const cached = expandedDetailCache[cacheKey];
    if (cached) {
      setExpandedDetail(cached);
      setExpandedBusy(false);
      return;
    }
    let active = true;
    setExpandedBusy(true);
    setExpandedDetail(null);
    api<CompendiumItemDetail>(`/api/compendium/items/${summary.id}${detailRuleset ? `?ruleset=${detailRuleset}` : ""}`)
      .then((detail) => {
        if (!active) return;
        setExpandedDetail(detail);
        setExpandedDetailCache((previous) => ({ ...previous, [cacheKey]: detail }));
      })
      .catch(() => { if (active) setExpandedDetail(null); })
      .finally(() => { if (active) setExpandedBusy(false); });
    return () => { active = false; };
  }, [expandedItemId, expandedDetailCache, itemIndex, items, ruleset]);

  return {
    items, setItems, containers, setContainers, pickerOpen, setPickerOpen, saving, setSaving,
    itemIndex, expandedItemId, setExpandedItemId, collapsedContainerIds, setCollapsedContainerIds,
    expandedDetail, expandedBusy, itemEditMode, setItemEditMode, partyStashItems, setPartyStashItems,
    partyCapacityLbs, partyCurrency, savePartyCurrency, conflict, setConflict,
  };
}

export type CharacterInventorySyncState = ReturnType<typeof useCharacterInventorySync>;
