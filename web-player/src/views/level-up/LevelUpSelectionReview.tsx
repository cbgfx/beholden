import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";

export function LevelUpSelectionReview({ groups }: {
  groups: Array<{ title: string; selected: string[]; previous?: string[]; options?: Array<{ id: string; name: string }> }>;
}) {
  const t = useUiTranslation("playerUi");
  return <dl>
    {groups.filter((group) => group.selected.length > 0 || (group.previous?.length ?? 0) > 0).map((group, index) => <div key={index} style={{ marginBottom: 8 }}>
      <dt style={{ fontWeight: 700 }}>{group.title}</dt>
      <dd style={{ marginLeft: 0 }}>
        {group.previous && <span>{t("Previously")}: {group.previous.map((id) => group.options?.find((option) => option.id === id)?.name ?? t(id)).join(", ") || t("None")} → </span>}
        {group.selected.map((id) => group.options?.find((option) => option.id === id)?.name ?? t(id)).join(", ") || t("None")}
      </dd>
    </div>)}
  </dl>;
}
