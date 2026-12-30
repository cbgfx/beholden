import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { displayNoteTitle } from "./dbConverters.js";

describe("the title worked out from an untitled note", () => {
  it("leaves out checklist boxes and link addresses", () => {
    assert.equal(displayNoteTitle("Note", "- [ ] Find [Rylian](/binder/b/mortals/r)\n- [x] Rest"), "Find Rylian");
    assert.equal(displayNoteTitle("Note", "- [ ]\n## Ambush"), "Ambush");
  });
});
