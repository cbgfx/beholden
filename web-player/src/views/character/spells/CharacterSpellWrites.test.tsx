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
