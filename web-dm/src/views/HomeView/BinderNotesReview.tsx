import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { Modal } from "@/components/overlay/Modal";
import { Button } from "@/ui/Button";
import { theme } from "@/theme/theme";
import type { BinderImportPreview } from "@/services/binderApi";

/** Asked when the chosen file came from a Binder that is already here. */
export function BinderNotesReview({ existing, busy, error, onClose, onNotes, onNewBinder }: {
  existing: NonNullable<BinderImportPreview["existing"]>;
  busy: boolean;
  error: string;
  onClose: () => void;
  onNotes: (mode: "update" | "replace") => void;
  onNewBinder: () => void;
}) {
  const t = useUiTranslation("dmUi");
  const { changed, editedSince } = existing;
  return (
    <Modal isOpen title={t("Update or Replace Notes")} onClose={() => { if (!busy) onClose(); }} width={620}>
      <div style={{ padding: 16, display: "grid", gap: 14 }}>
        <strong style={{ overflowWrap: "anywhere" }}>{existing.name}</strong>
        <div>{t("This Binder already exists. Only its notes change: pictures, characters and campaigns stay as they are.")}</div>
        <div>{t("Notes that differ from the file: {{value1}}", { value1: changed })}</div>
        {editedSince.length ? (
          <div>
            <div>{t("Edited in Beholden since the export: {{value1}}", { value1: editedSince.length })}</div>
            <div style={{ color: theme.colors.muted, maxHeight: 120, overflowY: "auto", overflowWrap: "anywhere" }}>{editedSince.join(", ")}</div>
          </div>
        ) : null}
        <div><strong>{t("Update Notes")}</strong>: {t("keeps the notes you edited since the export.")}</div>
        <div><strong>{t("Replace Notes")}</strong>: {t("overwrites every note with the one in the file.")}</div>
        {error ? <div role="alert" style={{ color: theme.colors.red }}>{error}</div> : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "flex-end" }}>
          <Button variant="ghost" disabled={busy} onClick={onClose}>{t("Cancel")}</Button>
          <Button variant="ghost" disabled={busy} onClick={onNewBinder}>{t("Import as a new Binder")}</Button>
          <Button variant="ghost" disabled={busy || !changed} onClick={() => onNotes("replace")}>{t("Replace Notes")}</Button>
          <Button disabled={busy || !changed} onClick={() => onNotes("update")}>{t("Update Notes")}</Button>
        </div>
      </div>
    </Modal>
  );
}
