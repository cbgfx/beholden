import React from "react";
import { useUiTranslation } from "../i18n/useUiTranslation";
import { PALETTE } from "./colors";
import { hasRefetchFailures, retryFailedRefetches, subscribeRefetchFailures } from "./refetchFailures";

/** Shown while a live update couldn't be loaded, even after retrying. */
export function RefetchFailureNotice() {
  const translateUi = useUiTranslation("sharedUi");
  const failed = React.useSyncExternalStore(subscribeRefetchFailures, hasRefetchFailures);
  if (!failed) return null;
  return (
    <div
      role="status"
      style={{
        position: "fixed", left: "50%", bottom: 16, transform: "translateX(-50%)", zIndex: 10000,
        display: "flex", alignItems: "center", gap: 12, maxWidth: "calc(100vw - 32px)", boxSizing: "border-box",
        padding: "10px 14px", borderRadius: 10, border: `1px solid ${PALETTE.colorOrange}`,
        background: PALETTE.bg, color: PALETTE.text, fontSize: "var(--fs-small)",
        boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
      }}
    >
      <span>{translateUi("Some changes couldn't be loaded. What you see may be out of date.")}</span>
      <button
        type="button"
        onClick={retryFailedRefetches}
        style={{
          flexShrink: 0, minHeight: 32, padding: "4px 12px", borderRadius: 8, cursor: "pointer", font: "inherit",
          fontWeight: 700, color: PALETTE.textDark, background: PALETTE.accentPrimary, border: 0,
        }}
      >
        {translateUi("Try again")}
      </button>
    </div>
  );
}
