import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { ReferencedMarkdown as MarkdownRichText } from "@beholden/shared/ui/ReferencedMarkdown";
import { WysiwygNoteEditor } from "@beholden/shared/ui";
import { IconPencil } from "@/icons";
import { Button } from "@/ui/Button";
import { theme } from "@/theme/theme";
import { useRichTextDraft } from "./useRichTextDraft";

export function BinderRichTextField(props: {
  sourceField: string;
  label: string;
  value: string | null;
  canEdit: boolean;
  onSave: (value: string | null) => Promise<void>;
  mentions?: Array<{ id: string; label: string; href: string; type?: string }>;
  validMentionIds?: Set<string>;
  binderId: string;
}) {
  const translateUi = useUiTranslation("dmUi");
  const { editing, draft, saving, saved, error, setDraft, startEditing, cancel, save } = useRichTextDraft(props.value, props.onSave, `binder-draft:${props.binderId}:${window.location.pathname}:${props.sourceField}`);
  return <section>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <div style={{ color: theme.colors.muted, fontSize: "var(--fs-small)", fontWeight: 750, textTransform: "uppercase" }}>{props.label}</div>
      {saved && <span role="status" style={{ color: theme.colors.green }}>{translateUi("Saved ✓")}</span>}
      {props.canEdit && !editing ? <button type="button" onClick={startEditing} title={translateUi("Edit {{value1}}", { value1: props.label.toLocaleLowerCase() })} style={{ display: "inline-flex", alignItems: "center", gap: 5, border: 0, background: "transparent", color: theme.colors.muted, cursor: "pointer", padding: "2px 4px", font: "inherit", fontSize: "var(--fs-small)", fontWeight: 750 }}>
        <IconPencil size={13} /> {translateUi("Edit")}
      </button> : null}
    </div>
    {editing ? <div style={{ display: "grid", gap: 9, marginTop: 7 }}>
      <WysiwygNoteEditor value={draft} onChange={setDraft} mentions={props.mentions} placeholder={translateUi("Add {{value1}}…", { value1: props.label.toLocaleLowerCase() })} minHeight={220} theme={{ radius: theme.radius.control, panelBorder: theme.colors.panelBorder, inputBg: theme.colors.inputBg, text: theme.colors.text }} />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button variant="ghost" disabled={saving} onClick={cancel}>{translateUi("Cancel")}</Button>
            <Button disabled={saving} onClick={save}>{saving ? translateUi("Saving…") : error ? translateUi("Retry save") : translateUi("Save")}</Button>
            {error ? <div role="alert">{error} {translateUi("Your draft is kept. Try saving again.")}</div> : null}
      </div>
    </div> : <div style={{ minHeight: 54, marginTop: 7, padding: "7px 8px", color: props.value ? theme.colors.text : theme.colors.muted, lineHeight: 1.55 }}>
      {props.value ? <MarkdownRichText sourceField={props.sourceField} text={props.value} validMentionIds={props.validMentionIds} binderId={props.binderId} /> : translateUi("No {{value1}} yet.", { value1: props.label.toLocaleLowerCase() })}
    </div>}
  </section>;
}
