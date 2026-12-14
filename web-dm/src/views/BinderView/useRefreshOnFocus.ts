import { useEffect } from "react";

export function useRefreshOnFocus(reload: () => void | Promise<void>): void {
  useEffect(() => {
    const onFocus = () => void reload();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reload]);
}
