import { splitNoteChecklist } from "@beholden/shared/ui/checklistMarkdown";
import type { BoardColumn, Note } from "@/domain/types/domain";

/** The first column, for campaign notes not sorted into one of the DM's own columns. It is always
 * there, and is not stored. */
export const CAMPAIGN_COLUMN = "campaign";

export const columnOf = (note: Note): string => note.boardColumnId ?? CAMPAIGN_COLUMN;

/** Every note under the id of its column, in the order given. A note whose column is gone counts as
 * a campaign note, so that it can never be on the board without being shown. */
export function groupByColumn(notes: Note[], columns: BoardColumn[]): Map<string, Note[]> {
  const groups = new Map<string, Note[]>([CAMPAIGN_COLUMN, ...columns.map((column) => column.id)].map((id) => [id, []]));
  for (const note of notes) (groups.get(columnOf(note)) ?? groups.get(CAMPAIGN_COLUMN)!).push(note);
  return groups;
}

/** Puts a card in a column, in front of another card or at the end. The list's own order is the
 * order on screen. Returns the same list when nothing would change. */
export function moveCard(notes: Note[], noteId: string, columnId: string, beforeId: string | null): Note[] {
  const note = notes.find((entry) => entry.id === noteId);
  if (!note || beforeId === noteId) return notes;
  const moved = { ...note, boardColumnId: columnId === CAMPAIGN_COLUMN ? null : columnId };
  const rest = notes.filter((entry) => entry.id !== noteId);
  const index = beforeId === null ? -1 : rest.findIndex((entry) => entry.id === beforeId);
  const next = index < 0 ? [...rest, moved] : [...rest.slice(0, index), moved, ...rest.slice(index)];
  const orderIn = (list: Note[]) => list.filter((entry) => columnOf(entry) === columnId).map((entry) => entry.id).join();
  return orderIn(next) === orderIn(notes) ? notes : next;
}

export function moveId(ids: string[], id: string, beforeId: string | null): string[] {
  if (beforeId === id) return ids;
  const rest = ids.filter((entry) => entry !== id);
  const index = beforeId === null ? -1 : rest.indexOf(beforeId);
  rest.splice(index < 0 ? rest.length : index, 0, id);
  return rest.join() === ids.join() ? ids : rest;
}

const plain = (line: string) =>
  line
    .replace(/^\s*(?:#{1,6}\s+|[-*]\s+|:::toggle\s+)/, "")
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*|__|\*/g, "")
    .trim();

export type CardMention = { label: string; href: string };

/** What a card shows of its note: a little plain text and the Binder records it mentions. */
export function cardSummary(note: Note) {
  const { body, items } = splitNoteChecklist(note.text);
  const lines = body
    .split("\n")
    .filter((line) => !/^\s*(?::::|---+)\s*$/.test(line))
    .map(plain)
    .filter(Boolean);
  // An untitled note is already named after its first line.
  if (note.titleIsDerived && lines[0] === note.title) lines.shift();
  const mentions = new Map<string, CardMention>();
  for (const [, label, href] of note.text.matchAll(/\[([^\]]+)\]\((\/binder\/[^)\s]+)\)/g)) {
    mentions.set(href!, { label: label!, href: href! });
  }
  return { items, preview: lines.join(" ").slice(0, 240), mentions: [...mentions.values()] };
}

export function matchesSearch(note: Note, search: string): boolean {
  const query = search.trim().toLocaleLowerCase();
  return !query || `${note.title}\n${note.text}`.toLocaleLowerCase().includes(query);
}
