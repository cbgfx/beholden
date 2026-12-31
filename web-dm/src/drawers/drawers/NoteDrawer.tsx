import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React from "react";
import { Button } from "@/ui/Button";
import { Select } from "@/ui/Select";
import { api, jsonInit } from "@/services/api";
import { createAdventureNote, createCampaignNote, fetchNoteById, moveNote } from "@/services/collectionApi";
import { useStore, type DrawerState } from "@/store";
import type { DrawerContent } from "@/drawers/types";
import { theme } from "@/theme/theme";
import { NoteEditorFields } from "@beholden/shared/ui";
import { useConfirm } from "@/confirm/ConfirmContext";
import { useBinderMentions } from "@/drawers/useBinderMentions";

type NoteDrawerState = Exclude<Extract<DrawerState, { type: "note" } | { type: "editNote"; noteId: string }>, null>;

export function NoteDrawer(props: {
  drawer: NoteDrawerState;
  close: () => void;
  refreshCampaign: (cid: string) => Promise<void>;
  refreshAdventure: (aid: string | null) => Promise<void>;
}): DrawerContent {
  const translateUi = useUiTranslation("dmUi");
  const { state } = useStore();
  const confirm = useConfirm();
  const mentions = useBinderMentions(state.campaigns.find((campaign) => campaign.id === state.selectedCampaignId)?.binderId);
  const draftKey = `campaign-note-draft:${props.drawer.type === "editNote" ? props.drawer.noteId : `${props.drawer.scope}:${props.drawer.scope === "campaign" ? props.drawer.campaignId : props.drawer.adventureId}`}`;
  const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(draftKey) ?? "null") as { title: string; text: string; base?: string } | null; } catch { return null; } };
  const clearDraft = () => { try { sessionStorage.removeItem(draftKey); } catch { /* optional storage */ } };
  const keepDraft = (nextTitle: string, nextText: string) => { try { sessionStorage.setItem(draftKey, JSON.stringify({ title: nextTitle, text: nextText, base: loaded.current.text })); } catch { /* optional storage */ } };
  const [title, setTitle] = React.useState("");
  const [text, setText] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  // What the note is listed as while it has no title of its own: its first line.
  const [derivedTitle, setDerivedTitle] = React.useState("");
  // Which note the boxes were filled from. Once they hold what someone is typing, a refreshed
  // note list must not overwrite them: any change anywhere in the campaign refetches that list,
  // so a second DM saving a note used to wipe whatever the first one had typed so far.
  const filledFrom = React.useRef<string | null>(null);
  // Set as soon as anyone types, so a late arriving fetch cannot land on top of their words.
  const edited = React.useRef(false);
  // What the server had when this note was opened, so a save can send only what actually changed.
  // Sending both fields every time meant two DMs editing one note - one the title, one the text -
  // overwrote each other for no reason.
  const loaded = React.useRef<{ title: string; text: string }>({ title: "", text: "" });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // The text somebody else saved while this note was being edited, once a save ran into it.
  const [theirText, setTheirText] = React.useState<string | null>(null);
  // The plot board column of a campaign note, "" being the first. Null means nobody picked one, so
  // a save cannot undo a move made elsewhere in the meantime.
  const drawer = props.drawer;
  const openNote = drawer.type === "editNote" ? state.campaignNotes.find((note) => note.id === drawer.noteId) : undefined;
  const isCampaignNote = drawer.type === "note" ? drawer.scope === "campaign" : openNote !== undefined;
  const [place, setPlace] = React.useState<string | null>(null);
  const currentPlace = openNote?.boardColumnId ?? "";

  React.useEffect(() => {
    const d = props.drawer;
    const opened = draftKey;
    const cached = readDraft();
    if (filledFrom.current === opened) return;
    setTheirText(null);

    if (d.type !== "editNote") {
      filledFrom.current = opened;
      edited.current = false;
      loaded.current = { title: "", text: "" };
      setError(null);
      setTitle(cached?.title ?? "");
      setText(cached?.text ?? "");
      edited.current = cached !== null;
      setDerivedTitle("");
      return;
    }

    const n = [...state.campaignNotes, ...state.adventureNotes].find((x) => x.id === d.noteId);
    // The list may not have arrived yet; try again when it does rather than showing empty boxes.
    if (!n) return;

    filledFrom.current = opened;
    edited.current = false;
    setError(null);
    // The stored title, which is the sentinel while the note has none of its own.
    loaded.current = { title: n.titleIsDerived ? "Note" : n.title, text: cached?.base ?? n.text ?? "" };
    // A title worked out from the text belongs in the placeholder, not the box. Putting it in the
    // box meant opening a note and saving it froze that first line as the title for good.
    setTitle(cached?.title ?? (n.titleIsDerived ? "" : n.title));
    setDerivedTitle(n.titleIsDerived ? n.title : "");
    setText(cached?.text ?? n.text ?? "");
    edited.current = cached !== null;
    if (n.text) return;
    let cancelled = false;
    setLoading(true);
    fetchNoteById(d.noteId)
      .then((full) => {
        if (cancelled || edited.current) return;
        loaded.current = { title: full.titleIsDerived ? "Note" : full.title ?? "", text: full.text ?? "" };
        setTitle(full.titleIsDerived ? "" : full.title ?? "");
        setDerivedTitle(full.titleIsDerived ? full.title ?? "" : "");
        setText(full.text ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  // Draft functions read the current key; only a different note triggers hydration.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.drawer, state.adventureNotes, state.campaignNotes, draftKey]);

  // A failed save keeps the drawer open with everything still in it, and says what went wrong.
  // It used to close regardless, so the note simply did not save and nothing said so.
  const submit = React.useCallback(async () => {
    const d = props.drawer;
    setSaving(true);
    setError(null);
    try {
      if (d.type === "note") {
        const t = title.trim() || "Note";
        const body = text ?? "";
        if (d.scope === "campaign") {
          await createCampaignNote(d.campaignId, { title: t, text: body, boardColumnId: place || null });
        } else {
          const aid = d.adventureId!;
          await createAdventureNote(aid, { title: t, text: body });
        }
        clearDraft();
        props.close();
        return;
      }

      // Only the fields that actually changed, so a save cannot undo somebody else's edit to the
      // other one.
      const nextTitle = title.trim() || "Note";
      const changes: { title?: string; text?: string; previousText?: string } = {};
      if (nextTitle !== loaded.current.title) changes.title = nextTitle;
      if (text !== loaded.current.text) {
        changes.text = text;
        // Lets the server refuse this when the note was changed elsewhere since it was opened.
        changes.previousText = loaded.current.text;
      }
      if (Object.keys(changes).length > 0) {
        await api(`/api/notes/${d.noteId}`, jsonInit("PUT", changes));
      }
      if (place !== null && place !== currentPlace) await moveNote(d.noteId, place || null);
      clearDraft();
      props.close();
    } catch (cause) {
      if (d.type === "editNote" && (cause as { code?: string } | null)?.code === "note-conflict") {
        // Show the other version, and let the next save replace it.
        const latest = await fetchNoteById(d.noteId).catch(() => null);
        if (latest) {
          loaded.current.text = latest.text ?? "";
          setTheirText(loaded.current.text);
          keepDraft(title, text);
        }
      }
      setError(cause instanceof Error ? cause.message : translateUi("Could not save this note."));
    } finally {
      setSaving(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props, text, title, place, currentPlace, translateUi, draftKey]);

  async function remove(noteId: string) {
    if (!(await confirm({
      title: translateUi("Delete note"),
      message: translateUi("Delete this note? This cannot be undone."),
      intent: "danger",
    }))) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/api/notes/${noteId}`, { method: "DELETE" });
      clearDraft();
      props.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translateUi("Could not save this note."));
    } finally {
      setSaving(false);
    }
  }

  return {
    body: (
      <div style={{ display: "grid", gap: 10 }}>
        {loading ? <div style={{ fontSize: "var(--fs-small)", opacity: 0.7 }}>{translateUi("Loading note content...")}</div> : null}
        {error ? <div role="alert" style={{ fontSize: "var(--fs-small)", color: theme.colors.red }}>{error} {translateUi("Your draft is kept. Try saving again.")}</div> : null}
        {theirText !== null ? (
          <details style={{ fontSize: "var(--fs-small)" }}>
            <summary>{translateUi("The version saved on the other device. Saving yours replaces it.")}</summary>
            <pre style={{ whiteSpace: "pre-wrap", maxHeight: 220, overflow: "auto", margin: "6px 0 0" }}>{theirText}</pre>
          </details>
        ) : null}
        {isCampaignNote && state.boardColumns.length ? (
          <Select aria-label={translateUi("Column")} title={translateUi("Column")} value={place ?? currentPlace} onChange={(event) => setPlace(event.target.value)}>
            <option value="">{translateUi("Campaign Notes")}</option>
            {state.boardColumns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
          </Select>
        ) : null}
        <NoteEditorFields
          {...(derivedTitle ? { titlePlaceholder: derivedTitle } : {})}
          title={title}
          text={text}
          onTitleChange={(value) => { edited.current = true; setTitle(value); keepDraft(value, text); }}
          onTextChange={(value) => { edited.current = true; setText(value); keepDraft(title, value); }}
          textRows={10}
          mentions={mentions}
          labelColor={theme.colors.muted}
          textColor={theme.colors.text}
          borderColor={theme.colors.panelBorder}
          inputBg={theme.colors.inputBg}
          radius={theme.radius.control}
        />
      </div>
    ),
    footer: (
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        {props.drawer.type === "editNote" ? (
          <Button variant="danger" disabled={saving} style={{ marginRight: "auto" }} onClick={() => { if (props.drawer.type === "editNote") void remove(props.drawer.noteId); }}>
            {translateUi("Delete")}
          </Button>
        ) : null}
        <Button variant="ghost" disabled={saving} onClick={() => { clearDraft(); props.close(); }}>
          {translateUi("Cancel")}
        </Button>
        <Button onClick={submit} disabled={saving}>{saving ? translateUi("Saving…") : error ? translateUi("Retry save") : translateUi("Save")}</Button>
      </div>
    )
  };
}
