import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import { Link } from "react-router-dom";
import { Panel } from "@/ui/Panel";
import { fetchBinderHealth, type BinderHealth } from "@/services/binderApi";
import { theme, withAlpha } from "@/theme/theme";
import { useBinderResource } from "./useBinderResource";
import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";

export function BinderHealthWorkspace({ binderId, accent }: { binderId: string; accent: string }) {
  const translateUi = useUiTranslation("dmUi");
  const compact = useIsNarrow("(max-width: 1100px)");
  const { data: health, error } = useBinderResource<BinderHealth>(binderId, fetchBinderHealth);
  if (error) return <div role="alert" style={{ color: theme.colors.red }}>{error}</div>;
  if (!health) return <div style={{ color: theme.colors.muted }}>{translateUi("Checking Binder health…")}</div>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div
        style={{
          padding: "9px 12px",
          borderRadius: theme.radius.panel,
          background: withAlpha(health.healthy ? theme.colors.green : accent, 0.07),
        }}
      >
        <strong style={{ fontSize: "var(--fs-body)" }}>
          {health.healthy
            ? translateUi("Binder looks healthy")
            : translateUi("{{value1}} item{{value2}} to review", { value1: health.issueCount, value2: health.issueCount === 1 ? "" : "s" })}
        </strong>
        <div style={{ color: theme.colors.muted, marginTop: 5 }}>
          {translateUi("Diagnostics are non-destructive. Open a record to decide how it should be corrected.")}
        </div>
      </div>
      {health.groups.map((group) => (
        <Panel
          key={`${binderId}:${group.code}`}
          storageKey={`binder-health:${binderId}:${group.code}`}
          title={group.title}
          titleColor={group.issues.length && group.severity === "warning" ? theme.colors.red : accent}
          actions={<span style={{ color: theme.colors.muted }}>{group.issues.length}</span>}
        >
          {group.issues.map((issue, index) => (
            <Link
              key={`${issue.id}-${index}`}
              to={issue.route}
              style={{
                padding: "7px 0",
                display: "grid",
                gridTemplateColumns: compact ? "minmax(0,1fr)" : "minmax(180px,1fr) 2fr",
                ...(compact ? { overflowWrap: "anywhere", minHeight: 44 } : {}),
                gap: 12,
                borderTop: `1px solid ${withAlpha(theme.colors.panelBorder, 0.5)}`,
                color: theme.colors.text,
                textDecoration: "none",
              }}
            >
              <strong>{issue.name}</strong>
              <span style={{ color: theme.colors.muted }}>{issue.detail}</span>
            </Link>
          ))}
          {!group.issues.length ? <div style={{ color: theme.colors.muted }}>{translateUi("No issues found.")}</div> : null}
        </Panel>
      ))}
    </div>
  );
}
