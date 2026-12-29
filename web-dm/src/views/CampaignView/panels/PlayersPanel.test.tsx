// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ api: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/services/api", async original => ({ ...await original<object>(), api: h.api }));
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (s: string) => s }));
vi.mock("@/store", () => ({ useStore: () => ({ dispatch: h.dispatch }) }));
import { PlayersPanel } from "./PlayersPanel";
it("opens deletion directly from the trash button without opening the editor", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const edit = vi.fn(); const remove = vi.fn(); const noop = () => {};
  try {
    await act(async () => root.render(<PlayersPanel players={[{ id: "p1", campaignId: "c1", characterName: "Hero", playerName: "Pat", class: "Wizard", species: "Elf", level: 8, ac: 11, hpMax: 51, hpCurrent: 51 }] as never} combatants={[]} selectedEncounterId={null} onCreatePlayer={noop} onEditPlayer={edit} onDeletePlayer={remove} onAddPlayerToEncounter={noop} onFullRest={noop} />));
    expect(host.querySelector('button[title="More actions"]')).toBeNull();
    const button = host.querySelector<HTMLButtonElement>('button[title="Delete Character"]')!;
    await act(async () => button.click());
    expect(remove).toHaveBeenCalledWith("p1");
    expect(edit).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("keeps confirmed dead players behind the muted count and offers Revive instead of combat add", async () => {
  h.api.mockClear(); h.dispatch.mockClear();
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const noop = () => {};
  const player = { id:"dead",campaignId:"c1",characterName:"Fallen Hero",playerName:"Pat",class:"Wizard",species:"Elf",level:8,ac:11,hpMax:51,hpCurrent:0,isDead:true,deathSaves:{success:0,fail:0} };
  h.api.mockResolvedValue({id:"dead",campaignId:"c1",sheet:{...player},live:{hpCurrent:1,conditions:[],deathSaves:{success:0,fail:0}}});
  try {
    await act(async () => root.render(<PlayersPanel players={[player]} combatants={[]} selectedEncounterId="enc" onCreatePlayer={noop} onEditPlayer={noop} onDeletePlayer={noop} onAddPlayerToEncounter={noop} onFullRest={noop} />));
    expect(host.textContent).not.toContain("Fallen Hero");
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Dead Characters"]')!.click());
    expect(host.textContent).toContain("Fallen Hero");
    expect(host.querySelector('button[title="Add to encounter"]')).toBeNull();
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Revive")!.click());
    expect(h.api).toHaveBeenCalledWith("/api/players/dead/life-status",expect.objectContaining({method:"POST",body:JSON.stringify({action:"revive"})}));
    expect(h.dispatch).toHaveBeenCalledWith(expect.objectContaining({type:"upsertPlayer",player:expect.objectContaining({hpCurrent:1,deathSaves:{success:0,fail:0}})}));
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it("three failed saves show Dead and Mark as Dead without hiding the unconfirmed player", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host); const noop=()=>{};
  try {
    await act(async () => root.render(<PlayersPanel players={[{id:"p",campaignId:"c",characterName:"Hero",playerName:"Pat",class:"Wizard",species:"Elf",level:8,ac:11,hpMax:51,hpCurrent:0,deathSaves:{success:0,fail:3}}]} combatants={[]} selectedEncounterId="enc" onCreatePlayer={noop} onEditPlayer={noop} onDeletePlayer={noop} onAddPlayerToEncounter={noop} onFullRest={noop} />));
    expect(host.textContent).toContain("HeroDead");
    expect([...host.querySelectorAll("button")].some(button=>button.textContent==="Mark as Dead")).toBe(true);
    expect(host.querySelector('button[title="Add to encounter"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Dead Characters"]')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it("shows each player's creatures under them while building an encounter, each added once", async () => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host); const noop = () => {};
  const add = vi.fn();
  const bob = { id: "bob", monsterId: "m_steel_defender", name: "B.O.B", label: "Construct", hpMax: 45, hpCurrent: 40, ac: 17 };
  const player = (id: string, creatures?: unknown[]) => ({ id, campaignId: "c", characterName: `Hero ${id}`, playerName: "Pat", class: "Artificer", species: "Elf", level: 8, ac: 11, hpMax: 51, hpCurrent: 51, creatures });
  const show = (selectedEncounterId: string | null, combatants: unknown[] = []) => act(async () => root.render(<PlayersPanel players={[player("1", [bob]), player("2")] as never} combatants={combatants as never} selectedEncounterId={selectedEncounterId} onCreatePlayer={noop} onEditPlayer={noop} onDeletePlayer={noop} onAddPlayerToEncounter={noop} onAddCreatureToEncounter={add} onFullRest={noop} />));
  try {
    await show(null);
    expect(host.textContent).not.toContain("B.O.B");
    await show("enc");
    const rows = host.querySelectorAll('[role="group"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toBe("B.O.BConstruct1740/45");
    expect(rows[0]!.previousElementSibling!.textContent).toContain("Hero 1");
    await act(async () => rows[0]!.querySelector("button")!.click());
    expect(add).toHaveBeenCalledWith("1", "bob");
    await show("enc", [{ id: "x", encounterId: "enc", baseType: "monster", baseId: "m_steel_defender", companion: { playerId: "1", creatureId: "bob" } }]);
    expect(host.querySelector<HTMLButtonElement>('[role="group"] button')!.disabled).toBe(true);
  } finally { await act(async () => root.unmount()); host.remove(); }
});
