import { describe, expect, it } from "vitest";
import { deriveFeatHitPointMaxBonus, deriveFeatHitPointMaxParts } from "@/domain/character/featEffects";

describe("deriveFeatHitPointMaxBonus", () => {
  it("separates a flat boon from a per-level feat without dividing or rounding",()=>{
    const feat=(amount:any)=>({name:"HP feat",parsed:{grants:{effects:[{type:"hit_points",mode:"max_bonus",amount}]}}} as any);
    expect(deriveFeatHitPointMaxParts([feat({kind:"fixed",value:40})])).toEqual({flat:40,multiplier:0});
    expect(deriveFeatHitPointMaxParts([feat({kind:"character_level",multiplier:2})])).toEqual({flat:0,multiplier:2});
  });
  it("does not recover hit points from a feat name or description", () => {
    expect(deriveFeatHitPointMaxBonus([{
      id: "durable-build",
      name: "Durable Build",
      text: "Your Hit Point maximum increases by 3 for each character level you have.",
    }], 5)).toBe(0);
  });

  it("uses structured compendium mechanics when prose has no supported pattern", () => {
    expect(deriveFeatHitPointMaxBonus([{
      id: "custom-vitality",
      name: "Custom Vitality",
      text: "You are exceptionally resilient.",
      parsed: {
        grants: {
          effects: [{
            type: "hit_points",
            mode: "max_bonus",
            amount: { kind: "character_level", multiplier: 4 },
          }],
        },
      },
    }], 3)).toBe(12);
  });
});
