/** A note's checklist is stored in the note's own text, one item per line: "- [ ] open" or
 * "- [x] done". On screen it is a separate section under the text, so notes are split into the two
 * parts when they are opened and joined again when they change. Everything that reads or writes the
 * format goes through this file. */

export type ChecklistItem = { checked: boolean; text: string };
/** `line` counts from 0 in the note's whole text. */
export type StoredChecklistItem = ChecklistItem & { line: number };

/** Reads one line as a checklist item, or returns null when it is anything else. */
export function parseChecklistLine(line: string): ChecklistItem | null {
  // The box must be followed by a space or the end of the line: "- [x](url)" is a link in a bullet.
  const match = line.trim().match(/^[-*]\s+\[([ xX])\](?:\s+(.*))?$/);
  return match ? { checked: match[1] !== " ", text: match[2] ?? "" } : null;
}

/** Separates a note into its text and its checklist, wherever in the note the items were written. */
export function splitNoteChecklist(text: string): { body: string; items: StoredChecklistItem[] } {
  const items: StoredChecklistItem[] = [];
  const body: string[] = [];
  text.split("\n").forEach((source, line) => {
    const item = parseChecklistLine(source);
    if (!item) body.push(source);
    else if (item.text) items.push({ ...item, line });
  });
  // A note without a checklist comes back exactly as it was.
  return body.length === text.split("\n").length ? { body: text, items } : { body: body.join("\n").trimEnd(), items };
}

/** The reverse of splitNoteChecklist: the text first, then the checklist. */
export function joinNoteChecklist(body: string, items: ChecklistItem[]): string {
  // "- [ ] x" typed into the text box is kept as a bullet. Left alone it would be read back as an
  // item while also still being in the box, and so be added again with every key pressed.
  const text = body
    .split("\n")
    .map((line) => {
      const item = parseChecklistLine(line);
      return item ? `- ${item.text}`.trimEnd() : line;
    })
    .join("\n");
  if (!items.length) return text;
  const list = items.map((item) => `- [${item.checked ? "x" : " "}] ${item.text}`).join("\n");
  return text.trim() ? `${text.trimEnd()}\n\n${list}` : list;
}

/** Ticks or unticks the item on one line, leaving the rest of the note untouched. If the note has
 * changed and that line is no longer an item, the text comes back as it was. */
export function setChecklistLineChecked(text: string, lineIndex: number, checked: boolean): string {
  const lines = text.split("\n");
  const line = lines[lineIndex];
  if (line === undefined || !parseChecklistLine(line)) return text;
  lines[lineIndex] = line.replace(/\[[ xX]\]/, checked ? "[x]" : "[ ]");
  return lines.join("\n");
}
