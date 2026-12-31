import { useRef, useState } from "react";
import { setChecklistLineChecked } from "./checklistMarkdown";

type Stored = { id: string; text: string };

/**
 * Ticks checklist items in a list of notes without opening the editor, for notes saved whole.
 *
 * Quick ticks build on each other and are saved one after another, so none is lost and an older one
 * never lands last. Until the saved note has come back, `textOf` shows it as ticked. A failed save
 * takes the tick back and rejects, so that the note can say so.
 */
export function useChecklistTicks(save: (noteId: string, text: string) => Promise<unknown>) {
  const latestSave = useRef(save);
  latestSave.current = save;
  const pending = useRef(new Map<string, { text: string; saved: Promise<unknown> }>());
  // `from` is the stored text the ticks were made on. Once that changes, the stored text is newer.
  const [ticked, setTicked] = useState<Record<string, { from: string; text: string }>>({});

  const textOf = ({ id, text }: Stored) => (ticked[id]?.from === text ? ticked[id].text : text);

  const tick = async (note: Stored, line: number, checked: boolean): Promise<void> => {
    const previous = pending.current.get(note.id);
    const before = previous?.text ?? textOf(note);
    const text = setChecklistLineChecked(before, line, checked);
    if (text === before) return;
    setTicked((all) => ({ ...all, [note.id]: { from: note.text, text } }));
    const send = async () => latestSave.current(note.id, text);
    const entry = { text, saved: previous ? previous.saved.then(send, send) : send() };
    pending.current.set(note.id, entry);
    // A later tick still waiting carries this one too, so only the last one settles anything.
    const isLatest = () => pending.current.get(note.id) === entry;
    try {
      await entry.saved;
      if (isLatest()) pending.current.delete(note.id);
    } catch (cause) {
      if (!isLatest()) return;
      pending.current.delete(note.id);
      setTicked(({ [note.id]: _failed, ...rest }) => rest);
      throw cause;
    }
  };

  return { textOf, tick };
}
