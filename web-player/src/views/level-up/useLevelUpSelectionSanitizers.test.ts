// @vitest-environment jsdom
import React from "react";
import { expect, it } from "vitest";
import { renderHook } from "@beholden/shared/tests/renderHook";
import { useLevelUpSelectionSanitizers } from "./useLevelUpSelectionSanitizers";

it("preserves expertise in skills granted by this level-up", async () => {
  const noop = () => {};
  const expertiseChoices = [{ key: "choice", source: "Blessings of Knowledge", count: 2 }];
  const expertiseSkills = ["Arcana", "History"];
  const hook = await renderHook(() => {
    const [chosen, setChosenExpertise] = React.useState({ choice: expertiseSkills } as Record<string, string[]>);
    useLevelUpSelectionSanitizers({
      char: null, classCantrips: [], classSpells: [], classInvocations: [], classSpellOptionsLoaded: false,
      existingClassSpellNames: [], cantripCount: 0, maxSpellLevel: 0, prepCount: 0, allowedInvocationIds: new Set(),
      invocCount: 0, setChosenCantrips: noop, setChosenSpells: noop, setChosenInvocations: noop,
      expertiseChoices, expertiseReplacementChoices: [], proficientSkills: [], expertiseSkills, existingExpertise: [], setChosenExpertise,
    });
    return chosen;
  });
  expect(hook.result).toEqual({ choice: expertiseSkills });
});
