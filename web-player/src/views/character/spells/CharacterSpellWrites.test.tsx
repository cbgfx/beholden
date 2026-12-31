// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RichSpellsPanel } from "./CharacterSpellsPanel";

const mocks=vi.hoisted(()=>({api:vi.fn()}));
vi.mock("@/services/api",()=>({api:mocks.api}));
vi.mock("@beholden/shared/i18n/useUiTranslation",()=>({useUiTranslation:()=> (text:string,values?:Record<string,string>)=>text.replace("{{value1}}",values?.value1??"")}));

it("shows refused add and remove requests in the real spell drawer without unhandled rejections",async()=>{
  const shield={id:"shield",name:"Shield",level:1,text:"Shield text"},cure={id:"cure",name:"Cure Wounds",level:1,text:"Cure text"};
  mocks.api.mockImplementation(async(url:string)=>url.includes("/search")?[cure]:{rows:[{query:"shield",match:shield}]});
  const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
  const add=vi.fn().mockRejectedValue(new Error("Reload before changing this build"));
  const remove=vi.fn().mockRejectedValue(new Error("A newer spell list was saved"));
  try {
    await act(async()=>root.render(<RichSpellsPanel spells={[{...shield,source:"Wizard"}]} pb={2} scores={{str:10,dex:10,con:10,int:16,wis:10,cha:10}} accentColor="#fff" classDetail={null} charLevel={1}
      usedSpellSlots={{}} preparedSpells={[]} onSlotsChange={async()=>{}} onPreparedChange={async()=>{}} onAddSpell={add} onRemoveSpell={remove}/>));
    const open=document.querySelector<HTMLButtonElement>('button[title="Add spell"]');expect(open).toBeTruthy();
    await act(async()=>open!.click());
    const removeButton=document.querySelector<HTMLButtonElement>('button[title="Remove Shield"]');expect(removeButton).toBeTruthy();
    await act(async()=>removeButton!.click());
    expect(remove).toHaveBeenCalledWith("Shield");
    expect([...document.querySelectorAll('[role="alert"]')].some(entry=>entry.textContent?.includes("newer spell list"))).toBe(true);
    const search=document.querySelector<HTMLInputElement>('input[placeholder]')!;expect(search).toBeTruthy();
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(search,"Cure");search.dispatchEvent(new Event("input",{bubbles:true}));});
    const choice=[...document.querySelectorAll<HTMLButtonElement>("button")].find(button=>button.textContent?.includes("Cure Wounds"));expect(choice).toBeTruthy();
    await act(async()=>choice!.click());expect(add).toHaveBeenCalledWith({id:"cure",name:"Cure Wounds",level:1});
    expect([...document.querySelectorAll('[role="alert"]')].some(entry=>entry.textContent?.includes("Reload before"))).toBe(true);
  } finally {await act(async()=>root.unmount());host.remove();}
});

it("does not allow removing spells granted by a feat or non-class source",async()=>{
  const blast={id:"eldritch-blast",name:"Eldritch Blast",level:0,text:"Beam of crackling energy."};
  const shield={id:"shield",name:"Shield",level:1,text:"Shield text"};
  mocks.api.mockImplementation(async()=>({rows:[{query:"eldritch-blast",match:blast},{query:"shield",match:shield}]}));
  const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(
      <RichSpellsPanel
        spells={[
          {...blast,source:"Magic Initiate (Warlock)"},
          {...shield,source:"Wizard"},
        ]}
        pb={2}
        scores={{str:10,dex:10,con:10,int:16,wis:10,cha:10}}
        accentColor="#fff"
        classDetail={null}
        charLevel={1}
        addSpellSourceLabel="Wizard"
        usedSpellSlots={{}}
        preparedSpells={[]}
        onSlotsChange={async()=>{}}
        onPreparedChange={async()=>{}}
        onAddSpell={async()=>{}}
        onRemoveSpell={async()=>{}}
      />
    ));
    const open=document.querySelector<HTMLButtonElement>('button[title="Add spell"]');
    expect(open).toBeTruthy();
    await act(async()=>open!.click());
    expect(document.querySelector('button[title="Remove Shield"]')).toBeTruthy();
    expect(document.querySelector('button[title="Remove Eldritch Blast"]')).toBeNull();
    const blastRow=[...document.querySelectorAll<HTMLElement>("*")].find(el=>el.textContent==="Eldritch Blast");
    expect(blastRow).toBeTruthy();
    await act(async()=>blastRow!.click());
    expect(document.body.textContent).toContain("Granted by: Magic Initiate (Warlock)");
    expect([...document.querySelectorAll("button")].some(b=>b.textContent?.includes("Remove from spell list"))).toBe(false);
  } finally {await act(async()=>root.unmount());host.remove();}
});

it("shows Hex once with both its spell details and its feat's free-cast counter", async () => {
  const hex = { id: "hex", name: "Hex", level: 1, concentration: true, text: "Hex spell details." };
  mocks.api.mockResolvedValue({ rows: [{ query: "hex", match: hex }] });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const change = vi.fn();
  try {
    await act(async () => root.render(
      <RichSpellsPanel
        spells={[{ ...hex, source: "Warlock" }]}
        grantedSpells={[{
          key: "feat-hex",
          spellName: "Hex",
          spellId: "hex",
          sourceName: "Magic Initiate (Warlock)",
          mode: "limited",
          note: "No spell slot required.",
          resourceKey: "free-hex",
        }]}
        resources={[{ key: "free-hex", name: "Hex", current: 1, max: 1, reset: "L" }]}
        onResourceChange={change}
        pb={2}
        scores={{ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 }}
        accentColor="#fff"
        classDetail={null}
        charLevel={1}
        usedSpellSlots={{}}
        preparedSpells={[]}
        onSlotsChange={async () => {}}
        onPreparedChange={async () => {}}
      />,
    ));
    const rows = [...host.querySelectorAll<HTMLElement>(".character-hover-row")];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Hex");
    expect(rows[0].textContent).toContain("Magic Initiate (Warlock)");
    expect(rows[0].textContent).toContain("1/1");
    expect(host.textContent).not.toContain("Granted Spells");

    await act(async () => rows[0].querySelector<HTMLButtonElement>('button[aria-label="Spend a free cast"]')!.click());
    expect(change).toHaveBeenCalledWith("free-hex", -1);
    await act(async () => rows[0].click());
    expect(document.body.textContent).toContain("Hex spell details.");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("keeps slot controls independent of the level heading and preserves always-prepared cantrips", async () => {
  const spells = [{ id: "light", name: "Light", level: 0 }, { id: "shield", name: "Shield", level: 1 }];
  mocks.api.mockResolvedValue({ rows: spells.map(match => ({ query: match.id, match })) });
  const host = document.createElement("div");
  const root = createRoot(host);
  const spend = vi.fn(async () => {});
  try {
    await act(async () => root.render(<RichSpellsPanel
      spells={spells.map(spell => ({ ...spell, source: "Wizard" }))} pb={2} scores={{ str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 }}
      accentColor="#fff" classDetail={null} charLevel={1} usedSpellSlots={{}}
      spellSlotState={{ casterLevel: 1, sharedSlots: [0, 2], pactPools: [] }}
      preparedSpells={["shield"]} preparedLimit={1} usesFlexiblePreparedList
      onSlotsChange={spend} onPreparedChange={vi.fn()} onAddSpell={vi.fn()} onRemoveSpell={vi.fn()}
    />));
    expect(host.querySelector('button[title="Cantrip (always prepared)"]')?.getAttribute("aria-pressed")).toBe("true");
    const slots = host.querySelectorAll<HTMLButtonElement>('button[title="Expend slot"]');
    await act(async () => slots[1]!.click());
    expect(spend).toHaveBeenCalledWith({ "1": 1 });
    expect(host.textContent).toContain("Shield");
    const heading = [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find(b => b.textContent === "1st Level")!;
    await act(async () => heading.click());
    expect(host.textContent).not.toContain("Shield");
    expect(host.textContent).toContain("Light");
    expect(spend).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
  }
});

it("browses every page on open and excludes known and granted spells even at the prepared limit", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const shield = { id: "shield", name: "Shield", level: 1 };
  const hex = { id: "hex", name: "Hex", level: 1 };
  const aid = { id: "aid", name: "Aid", level: 2 };
  mocks.api.mockImplementation(async (url: string) => {
    if (!url.includes("/search")) return { rows: [shield, hex].map(match => ({ query: match.id, match })) };
    const params = new URL(url, "http://localhost").searchParams;
    if (params.get("offset") === "250") return [aid];
    return [shield, hex, ...Array.from({ length: 248 }, (_, i) => ({ id: String(i), name: "Spell " + i, level: 1 }))];
  });
  try {
    await act(async () => root.render(<RichSpellsPanel
      spells={[{ ...shield, source: "Wizard" }]} grantedSpells={[{
        key: "feat-hex", spellName: "Hex", spellId: "hex", sourceName: "Feat", mode: "at_will", note: "At will",
      }]}
      pb={2} scores={{ str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 }}
      accentColor="#fff" classDetail={null} charLevel={3} usedSpellSlots={{}}
      preparedSpells={["shield"]} preparedLimit={1} usesFlexiblePreparedList
      onSlotsChange={vi.fn()} onPreparedChange={vi.fn()} onAddSpell={vi.fn()}
    />));
    await act(async () => document.querySelector<HTMLButtonElement>('button[title="Add spell"]')!.click());
    expect(document.querySelector('[aria-label="Add Aid"]')).toBeTruthy();
    expect(document.querySelector('[aria-label="Add Spell 0"]')).toBeTruthy();
    expect(document.querySelector('[aria-label="Add Hex"]')).toBeNull();
    expect(document.querySelector('[aria-label="Add Shield"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("opens a spell with the dice of the highest slot the character has", async () => {
  const fireball = { id: "fireball", name: "Fireball", level: 3, text: "Boom.", rolls: [{ level: 3, formula: "8d6", effect: "fire" }, { level: 4, formula: "9d6", effect: "fire" }, { level: 5, formula: "10d6", effect: "fire" }] };
  mocks.api.mockResolvedValue({ rows: [{ query: "fireball", match: fireball }] });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<RichSpellsPanel spells={[{ ...fireball, source: "Wizard" }]} pb={3} scores={{ str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 }} accentColor="#fff"
      classDetail={{ id: "w", name: "Wizard", autolevels: [{ level: 7, slots: [4, 4, 3, 3, 1] }] } as never} charLevel={7}
      usedSpellSlots={{}} preparedSpells={["fireball"]} onSlotsChange={async () => {}} onPreparedChange={async () => {}} />));
    expect(document.body.textContent).not.toContain("9d6");
    await act(async () => [...document.querySelectorAll<HTMLElement>("*")].find((el) => el.textContent === "Fireball")!.click());
    expect(document.body.textContent).toContain("9d6");
    expect(document.body.textContent).not.toContain("10d6");
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("shows a third caster's own ability and every slot, also above the known spells", async () => {
  mocks.api.mockImplementation(async () => ({ rows: [{ query: "shield", match: { id: "shield", name: "Shield", level: 1, text: "Shield text" } }] }));
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<RichSpellsPanel spells={[{ id: "shield", name: "Shield", level: 1, source: "Rogue" }]} pb={3}
      scores={{ str: 10, dex: 16, con: 10, int: 12, wis: 18, cha: 10 }} accentColor="#fff" classDetail={{ name: "Rogue" } as never} charLevel={7}
      classSpellcastingStates={[{ classEntryId: "rogue", className: "Rogue", classLevel: 7, ability: "int", saveDc: 12, attackBonus: 4, preparedLimit: 0,
        prepares: false, preparedSpells: [], chosenCantrips: [], chosenSpells: ["shield"], chosenInvocations: [], pactMagic: false }] as never}
      spellSlotState={{ casterLevel: 7, sharedSlots: [0, 4, 2], pactPools: [] }}
      usedSpellSlots={{ 2: 1 }} preparedSpells={[]} onSlotsChange={async () => {}} onPreparedChange={async () => {}} />));
    expect(host.textContent).toContain("ABILITYINT");
    expect(host.textContent).toContain("SAVE DC12");
    expect(host.textContent).toContain("slots 4/4");
    expect(host.textContent).toContain("slots 1/2");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
