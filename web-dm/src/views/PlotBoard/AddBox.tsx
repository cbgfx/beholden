import React from "react";
import { newId } from "@beholden/shared/ui/newId";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";
import type { NewEntry } from "./usePlotBoard";

const LONGEST = 200;
/** The most entries the server takes in one go. */
const MOST = 500;

/**
 * The box for adding cards or columns one after another. Enter puts the name in a queue and empties
 * the box at once, so nobody has to wait for the server before typing the next one. Pasting several
 * lines adds one for each.
 *
 * What cannot be saved stays listed here, and the box stays open, until it is retried or discarded.
 */
export function AddBox(props: {
  label: string;
  /** Saves all of these, or fails and saves none. */
  onSave: (entries: NewEntry[]) => Promise<unknown>;
  onClose: () => void;
}) {
  const translateUi = useUiTranslation("dmUi");
  const [value, setValue] = React.useState("");
  const [unsaved, setUnsaved] = React.useState<NewEntry[]>([]);
  const [problem, setProblem] = React.useState<string | null>(null);
  const waiting = React.useRef<NewEntry[]>([]);
  const sending = React.useRef(false);
  // Set when the DM leaves the box; it closes as soon as everything is saved.
  const leaving = React.useRef(false);

  async function send() {
    if (sending.current) return; // the one already running takes the new entries along
    sending.current = true;
    while (waiting.current.length) {
      const batch = waiting.current.slice(0, MOST);
      try {
        await props.onSave(batch);
        waiting.current = waiting.current.slice(batch.length);
      } catch (cause) {
        // The ones after it wait too, so that a retry keeps the order.
        setUnsaved(waiting.current);
        waiting.current = [];
        leaving.current = false;
        setProblem(cause instanceof Error ? cause.message : String(cause));
      }
    }
    sending.current = false;
    if (leaving.current) props.onClose();
  }

  function add(names: string[]) {
    const entries = names.map((name) => name.trim()).filter(Boolean).map((name) => ({ id: newId(), name }));
    // Anything that failed before goes first.
    waiting.current = [...waiting.current, ...unsaved, ...entries];
    setUnsaved([]);
    setProblem(null);
    void send();
  }

  return (
    <div style={{ display: "grid", gap: 6 }}>
      <Input
        autoFocus
        aria-label={props.label}
        placeholder={props.label}
        maxLength={LONGEST}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onFocus={() => { leaving.current = false; }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            add([value]);
            setValue("");
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            setValue("");
            if (unsaved.length) return;
            leaving.current = true;
            void send();
          }
        }}
        onPaste={(event) => {
          const lines = event.clipboardData.getData("text/plain").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
          if (lines.length < 2) return;
          event.preventDefault();
          const tooLong = lines.find((line) => line.length > LONGEST);
          if (tooLong) setProblem(translateUi("Nothing was added. This line is longer than {{value1}} characters: {{value2}}", { value1: LONGEST, value2: `${tooLong.slice(0, 60)}…` }));
          else add(lines);
        }}
        onBlur={() => {
          // Going to Retry or Discard leaves the box too, but must not close it.
          if (unsaved.length) return;
          leaving.current = true;
          add([value]);
          setValue("");
        }}
        style={{ width: "100%", boxSizing: "border-box" }}
      />
      {problem ? <div role="alert" className="plot-error">{problem}</div> : null}
      {unsaved.length ? (
        <>
          <div>{translateUi("Not saved:")} {unsaved.slice(0, 5).map((entry) => entry.name).join(", ")}{unsaved.length > 5 ? ` … (${unsaved.length})` : ""}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <Button type="button" onClick={() => add([])}>{translateUi("Retry")}</Button>
            <Button type="button" variant="ghost" onClick={() => { setUnsaved([]); setProblem(null); }}>{translateUi("Discard")}</Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
