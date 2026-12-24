import React, { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { getDefaultI18n, interpolateTemplate, type I18nInstance, type TranslateOptions } from "./config";

export const I18nContext = createContext<I18nInstance | null>(null);

export function I18nProvider({ i18n, children }: { i18n: I18nInstance; children?: React.ReactNode }) {
  return <I18nContext.Provider value={i18n}>{children}</I18nContext.Provider>;
}

function subscribeNoop() {
  return () => {};
}

export function useI18nLanguage(i18n: I18nInstance | null): string {
  const subscribe = useCallback((onStoreChange: () => void) => {
    if (!i18n) return subscribeNoop();
    i18n.on("languageChanged", onStoreChange);
    return () => { i18n.off("languageChanged", onStoreChange); };
  }, [i18n]);
  const getSnapshot = useCallback(() => i18n?.language ?? "en", [i18n]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useTranslation(namespace?: string | string[]) {
  const i18n = useContext(I18nContext) ?? getDefaultI18n();
  const language = useI18nLanguage(i18n);
  const nsKey = Array.isArray(namespace) ? namespace.join("\0") : namespace ?? "";

  const t = useMemo(() => {
    void language;
    const defaultNs = nsKey ? (nsKey.includes("\0") ? nsKey.split("\0") : nsKey) : undefined;
    return (key: string, options?: TranslateOptions): string => {
      if (!i18n) return interpolateTemplate(options?.defaultValue ?? key, options);
      const ns = options?.ns ?? defaultNs;
      return i18n.t(key, ns !== undefined ? { ...options, ns } : options);
    };
  }, [i18n, language, nsKey]);

  return { t, i18n };
}
