// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { LevelDownClassSection } from "./LevelDownClassSection";
import { buildInitialHpProgressionHistory } from "@beholden/shared/domain/progressionHp";
const api = vi.hoisted(() => vi.fn());
vi.mock("@/services/api", () => ({ api, jsonInit: (method: string, body: unknown) => ({ method, body: JSON.stringify(body) }) }));

it.each([{ inventory: [] }, { inventory: [{ id: "sword", name: "Sword", quantity: 1 }] }])("reduces through the real UI without resubmitting unrelated inventory ($inventory)", async ({ inventory }) => {
  api.mockReset().mockResolvedValue({});
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const onDone = vi.fn(); const onError = vi.fn();
  const char = { id: "hero", updatedAt: 123, level: 2, hpMax: 16, hpCurrent: 13, characterData: { classes: [{ id: "fighter", classId: "fighter", className: "Fighter", level: 2 }], inventory, inventoryContainers: [], inventoryRev: 4, hpProgressionHistory: buildInitialHpProgressionHistory({ level: 2, hitDie: 10, constitution: 10, hpMax: 16, classEntryId: "fighter" }) } };
  try {
    await act(async () => root.render(<LevelDownClassSection char={char as never} classDetails={{ fighter: { id: "fighter", name: "Fighter", hd: 10, autolevels: [] } }} onDone={onDone} onError={onError} onCancel={() => {}} />));
    await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Reduce level")!.click());
    expect(api).toHaveBeenCalledOnce();
    const body = JSON.parse(api.mock.calls[0][1].body);
    expect(body).toMatchObject({ level: 1, hpMax: 10, hpCurrent: 7, expectedCharacterRevision: 123 });
    expect(body.characterData).not.toHaveProperty("inventory");
    expect(body.characterData).not.toHaveProperty("inventoryContainers");
    expect(onDone).toHaveBeenCalledOnce(); expect(onError).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); confirm.mockRestore(); }
});
