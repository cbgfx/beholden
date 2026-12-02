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
