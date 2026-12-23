import { useCallback, useEffect, useRef, useState } from "react";
import { useDebouncedTaskQueue } from "@beholden/shared/ui/useDebouncedTaskQueue";
import { fetchPartyInventory, fetchPartyInventoryItem, fetchPartyCurrency, patchPartyCurrency, type PartyCurrencyMap } from "@/services/inventoryApi";
import { useWs } from "@/services/ws";
import type { PartyStashItem } from "./CharacterInventoryPanelRows";
import { createPartyInventorySync } from "./partyInventorySync";

export function usePartyInventorySync(campaignId?: string | null) {
  const [partyStashItems, setPartyStashItems] = useState<PartyStashItem[]>([]);
  const [partyCapacityLbs, setPartyCapacityLbs] = useState<number | null>(null);
  const [partyCurrency, setPartyCurrency] = useState<PartyCurrencyMap>({ PP: 0, GP: 0, SP: 0, CP: 0 });
  const owner = useRef<ReturnType<typeof createPartyInventorySync> | null>(null);
  // Every read of the stash goes through the queue, which retries the ones that fail.
  const enqueue = useDebouncedTaskQueue();
  const refreshItems = useCallback((delayMs?: number) => enqueue("items", () => owner.current?.refresh(), delayMs), [enqueue]);
  const refreshCurrency = useCallback((delayMs?: number) => enqueue("currency", () => owner.current?.refreshCurrency(), delayMs), [enqueue]);
  useEffect(() => {
    setPartyStashItems([]);
    setPartyCapacityLbs(null);
    setPartyCurrency({ PP: 0, GP: 0, SP: 0, CP: 0 });
    if (!campaignId) return;
    const sync = createPartyInventorySync({
      inventory: () => fetchPartyInventory(campaignId),
      item: (id) => fetchPartyInventoryItem(campaignId, id),
      currency: () => fetchPartyCurrency(campaignId),
      patchCurrency: (patch) => patchPartyCurrency(campaignId, patch),
      snapshot: ({ items, partyCapacityLbs: capacity }) => { setPartyStashItems(items as PartyStashItem[]); setPartyCapacityLbs(capacity); },
      upsert: (item) => setPartyStashItems((previous) => {
        const index = previous.findIndex((entry) => entry.id === item.id);
        if (index < 0) return [...previous, item as PartyStashItem];
        return previous.map((entry, i) => i === index ? item as PartyStashItem : entry);
      }),
      remove: (id) => setPartyStashItems((previous) => previous.filter((item) => item.id !== id)),
      setCurrency: setPartyCurrency,
      scheduleRefresh: () => refreshItems(),
      scheduleCurrencyRefresh: () => refreshCurrency(0),
    });
    owner.current = sync;
    refreshItems(0);
    refreshCurrency(0);
    return () => { sync.dispose(); owner.current = null; };
  }, [campaignId, refreshItems, refreshCurrency]);
  useWs(useCallback((message) => {
    if (message.type === "ws:reconnected") {
      refreshItems(0);
      refreshCurrency(0);
      return;
    }
    const payload = message.payload as { campaignId?: string; action?: string; itemId?: string } | undefined;
    if (!campaignId || payload?.campaignId !== campaignId) return;
    if (message.type === "partyCurrency:delta") refreshCurrency(0);
    if (message.type === "partyInventory:delta") void owner.current?.delta(payload.action, payload.itemId);
    if (message.type === "players:delta") refreshItems();
  }, [campaignId, refreshItems, refreshCurrency]));
  const savePartyCurrency = useCallback((patch: Partial<PartyCurrencyMap>) =>
    owner.current?.saveCurrency(patch) ?? Promise.resolve(false), []);
  return { partyStashItems, setPartyStashItems, partyCapacityLbs, partyCurrency, savePartyCurrency };
}
