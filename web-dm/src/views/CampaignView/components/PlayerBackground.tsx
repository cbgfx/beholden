import { useEffect, useState } from "react";
import { ExpandableNoteItem, MarkdownRichText } from "@beholden/shared/ui";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { api } from "@/services/api";
import { theme } from "@/theme/theme";

type BackgroundProps = { campaignId: string; playerId: string };

export function PlayerBackgroundNote(props: BackgroundProps) {
  const t = useUiTranslation("dmUi");
  const [expanded, setExpanded] = useState(false);

  return (
    <ExpandableNoteItem
      title={t("Background")}
      expanded={expanded}
      onToggle={() => setExpanded(value => !value)}
      accentColor={theme.colors.accentPrimary}
      textColor={theme.colors.text}
      mutedColor={theme.colors.muted}
    >
      <PlayerBackground {...props} />
    </ExpandableNoteItem>
  );
}

function PlayerBackground({ campaignId, playerId }: BackgroundProps) {
  const t = useUiTranslation("dmUi");
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setText(null); setError(false);
    void api<{ text: string }>(`/api/campaigns/${campaignId}/players/${playerId}/background`, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setText(value.text); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [campaignId, playerId, attempt]);
  return <div>
    {error ? <div role="alert">{t("Could not load background.")} <button type="button" onClick={() => setAttempt((value) => value + 1)}>{t("Retry")}</button></div>
      : text === null ? t("Loading...") : text.trim() ? <MarkdownRichText text={text} /> : <span style={{ color: theme.colors.muted }}>{t("No background provided yet.")}</span>}
  </div>;
}
