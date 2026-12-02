// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SearchableSelect } from "./SearchableSelect";
vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (text: string) => text }));

it.each([{ name: "Plate Armor", ruleset: "5.5e" }, { name: "Scimitar", ruleset: "5.5e" }, { name: "Spear", ruleset: "5.5e" }, { name: "Staff", ruleset: "5.5e" }, { name: "Dragon", ruleset: "5e" }, { name: "Staff", ruleset: "5e" }])("puts exact $name ($ruleset) matches ahead of variants before applying the 40-result limit", async ({ name, ruleset }) => {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const options = Array.from({ length: 60 }, (_, i) => ({ id: `variant-${i}`, name: `Adamantine ${name} ${i} (${ruleset})` }));
  options.push({ id: "exact", name: `${name} (${ruleset})` }, { id: "prefix", name: `${name} +1 (${ruleset})` });
  try {
    await act(async () => root.render(<SearchableSelect value="" onChange={() => {}} options={options} />));
    const input = host.querySelector("input")!;
    await act(async () => { input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name); input.dispatchEvent(new Event("input", { bubbles: true })); });
    const labels = [...host.querySelectorAll("button")].map((button) => button.textContent);
    expect(labels.slice(1, 3)).toEqual([`${name} (${ruleset})`, `${name} +1 (${ruleset})`]);
    expect(labels).toHaveLength(41);
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it('B9: retains the first typed letter when clearing an existing selection', async () => {
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  function Harness(){ const [value,setValue]=React.useState('old');return <SearchableSelect value={value} onChange={setValue} options={[{id:'old',name:'Existing'}]}/>; }
  try {
    await act(async()=>root.render(<Harness/>));const input=host.querySelector('input')!;
    await act(async()=>input.focus());
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'R');input.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(input.value).toBe('R');
  }finally{await act(async()=>root.unmount());host.remove();}
});

