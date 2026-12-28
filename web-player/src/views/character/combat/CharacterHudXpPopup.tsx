import { useIsNarrow } from "@beholden/shared/ui/useIsNarrow";
import { useUiTranslation } from "@beholden/shared/i18n/useUiTranslation";
import React, { useEffect, useRef, useState } from "react";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";

export function CharacterHudXpPopup(props: {
  xpEarned: number;
  xpNeeded: number;
  xpLevelStart: number;
  xpInput: string;
  xpPopupOpen: boolean;
  setXpInput: (value: string) => void;
  setXpPopupOpen: React.Dispatch<React.SetStateAction<boolean>>;
  saveXp: (value: number) => Promise<void>;
  accentColor: string;
}) {
  const translateUi = useUiTranslation("playerUi");
  const phone = useIsNarrow("(max-width: 760px)");
  const { xpEarned, xpNeeded, xpLevelStart, xpInput, xpPopupOpen, setXpInput, setXpPopupOpen, saveXp, accentColor } = props;
  const xpPopupRef = useRef<HTMLDivElement | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!xpPopupOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (!xpPopupRef.current) return;
      const target = event.target;
      if (target instanceof Node && !xpPopupRef.current.contains(target)) {
        setXpPopupOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [xpPopupOpen, setXpPopupOpen]);

  if (xpNeeded <= 0) return null;

  return (
    <div ref={xpPopupRef} style={{ position: "relative" }}>
      <button
        onClick={() => {
          setXpInput(String(xpEarned));
          setXpPopupOpen((o) => !o);
        }}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          padding: "2px 4px",
          borderRadius: 6,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 4,
        }}
      >
        <span style={{ fontSize: "var(--fs-small)", fontWeight: 700, color: "#fff" }}>
          {xpEarned.toLocaleString()} / {xpNeeded.toLocaleString()} {translateUi("xp")}
        </span>
        <div style={{ width: "100%", minWidth: 80, height: 3, borderRadius: 2, background: "rgba(255,255,255,0.10)", overflow: "hidden" }}>
          {/* Progress through the CURRENT level's XP band, not raw xpEarned/xpNeeded -- otherwise
              hitting a level (xpEarned === xpLevelStart) shows an already-mostly-full bar instead
              of an empty one. */}
          <div style={{ height: "100%", borderRadius: 2, background: accentColor, width: `${Math.min(100, Math.max(0, ((xpEarned - xpLevelStart) / (xpNeeded - xpLevelStart)) * 100))}%`, transition: "width 0.5s ease" }} />
        </div>
      </button>
      {xpPopupOpen && (
        <div
          style={{
            position: phone ? "fixed" : "absolute",
            top: phone ? "max(12px, env(safe-area-inset-top))" : "calc(100% + 6px)",
            right: phone ? 12 : 0,
            zIndex: 100,
            background: C.chrome,
            border: `1px solid ${C.panelBorder}`,
            borderRadius: "var(--radius-ctrl)",
            padding: "12px 14px",
            minWidth: phone ? 0 : 200,
            ...(phone ? { left: 12, maxHeight: "calc(100dvh - 24px)", overflowY: "auto" as const } : {}),
            boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ fontSize: "var(--fs-small)", fontWeight: 700, color: C.muted, marginBottom: 2 }}>{translateUi("Edit XP")}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              autoFocus
              type="number"
              min={0}
              value={xpInput}
              onChange={(e) => setXpInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const v = parseInt(xpInput, 10);
                  if (!isNaN(v) && v >= 0) { setSaveError(null); saveXp(v).catch(() => setSaveError("Save failed")); }
                }
                if (e.key === "Escape") setXpPopupOpen(false);
              }}
              style={{
                flex: 1,
                minWidth: 0,
                padding: "6px 8px",
                borderRadius: 6,
                fontSize: "var(--fs-subtitle)",
                fontWeight: 700,
                border: `1px solid ${C.panelBorder}`,
                background: "rgba(255,255,255,0.07)",
                color: C.text,
                outline: "none",
                textAlign: "center",
              }}
            />
            <Button
              variant="primary"
              onClick={() => {
                const v = parseInt(xpInput, 10);
                if (!isNaN(v) && v >= 0) { setSaveError(null); saveXp(v).catch(() => setSaveError("Save failed")); }
              }}
              style={{ padding: "6px 12px", fontSize: "var(--fs-small)" }}
            >
              {translateUi("Save")}
            </Button>
          </div>
          <div style={{ display: "flex", gap: 5 }}>
            {[
              { label: "+100", amount: 100 },
              { label: "+1000", amount: 1000 },
              { label: translateUi("+Level"), amount: Math.max(0, xpNeeded - xpEarned) },
            ].map((quick) => (
              <Button
                key={quick.label}
                variant="ghost"
                onClick={() => {
                  const v = xpEarned + quick.amount;
                  setXpInput(String(v));
                  setSaveError(null);
                  saveXp(v).catch(() => setSaveError("Save failed"));
                }}
                style={{ flex: 1, padding: "4px 0", fontSize: "var(--fs-tiny)" }}
              >
                {quick.label}
              </Button>
            ))}
          </div>
          {saveError && (
            <div style={{ fontSize: "var(--fs-tiny)", color: "#ef4444", textAlign: "center" }}>{saveError}</div>
          )}
          {phone ? <Button variant="ghost" onClick={() => setXpPopupOpen(false)}>{translateUi("Close")}</Button> : null}
        </div>
      )}
    </div>
  );
}
