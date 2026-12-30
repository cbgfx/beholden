import type React from "react";
import { useTranslation } from "../i18n/react";
import { ChecklistEditor } from "./ChecklistEditor";
import { joinNoteChecklist, splitNoteChecklist } from "./checklistMarkdown";
import { FormField } from "./FormField";
import { Input } from "./Input";
import { WysiwygNoteEditor } from "./WysiwygNoteEditor";
import type { MentionOption } from "./useMentionAutocomplete";

export function NoteEditorFields(props: {
  title: string;
  text: string;
  onTitleChange: (value: string) => void;
  onTextChange: (value: string) => void;
  titlePlaceholder?: string;
  textPlaceholder?: string;
  textRows?: number;
  labelColor: string;
  textColor: string;
  borderColor: string;
  inputBg: string;
  radius?: number;
  /** Records "@" can link to. Leave out where mentions are not offered. */
  mentions?: MentionOption[];
}) {
  const { t } = useTranslation("shared");
  const radius = props.radius ?? 6;
  const labelStyle: React.CSSProperties = { fontSize: "var(--fs-small)", fontWeight: 700, color: props.labelColor, textTransform: "uppercase", letterSpacing: "0.06em" };
  const boxTheme = { radius, panelBorder: props.borderColor, inputBg: props.inputBg, text: props.textColor };
  // The note is one text; the checklist is only shown apart from the rest of it.
  const { body, items } = splitNoteChecklist(props.text);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <FormField label={t("noteEditorFields.titleLabel")} labelStyle={labelStyle}>
        <Input
          value={props.title}
          onChange={(event) => props.onTitleChange(event.target.value)}
          placeholder={props.titlePlaceholder ?? t("noteEditorFields.titlePlaceholder")}
          theme={boxTheme}
          style={{ width: "100%", boxSizing: "border-box", fontSize: "var(--fs-subtitle)", fontFamily: "inherit" }}
        />
      </FormField>
      <FormField label={t("noteEditorFields.textLabel")} labelStyle={labelStyle}>
        <WysiwygNoteEditor
          value={body}
          onChange={(value) => props.onTextChange(joinNoteChecklist(value, items))}
          mentions={props.mentions}
          placeholder={props.textPlaceholder ?? t("noteEditorFields.textPlaceholder")}
          minHeight={(props.textRows ?? 12) * 24}
          theme={boxTheme}
          style={{ width: "100%", boxSizing: "border-box", fontFamily: "inherit" }}
        />
      </FormField>
      <ChecklistEditor
        items={items}
        onChange={(next) => props.onTextChange(joinNoteChecklist(body, next))}
        mentions={props.mentions}
        labelStyle={labelStyle}
        mutedColor={props.labelColor}
        theme={boxTheme}
      />
    </div>
  );
}
