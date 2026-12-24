import { useCallback, useContext } from "react";
import { getDefaultI18n, interpolateTemplate } from "./config";
import { I18nContext, useI18nLanguage, useTranslation } from "./react";

export type UiTranslator = (source: string, values?: Record<string, unknown>) => string;

/** Source-key translations for interface copy. Never pass saved content or rule identifiers. */
export function useUiTranslation(namespace: "sharedUi" | "playerUi" | "dmUi"): UiTranslator {
  const { t } = useTranslation(namespace);
  return useCallback((source: string, values?: Record<string, unknown>) => t(source, {
    ...values,
    ns: [namespace, "sharedUi"],
    defaultValue: source,
    keySeparator: false,
    nsSeparator: false,
  }), [t, namespace]);
}

export function UiText({ text, namespace }: { text: string; namespace: "sharedUi" | "playerUi" | "dmUi" }) {
  const ui = useUiTranslation(namespace);
  return ui(text);
}

/** Stable callback for request handlers: changing language must not refetch or autosave data. */
export function useUiMessages(namespace: "sharedUi" | "playerUi" | "dmUi"): UiTranslator {
  const i18n = useContext(I18nContext) ?? getDefaultI18n();
  useI18nLanguage(i18n);
  return useCallback((source: string, values?: Record<string, unknown>) => {
    if (!i18n) return interpolateTemplate(source, values);
    return i18n.t(source, {
      ...values,
      ns: [namespace, "sharedUi"],
      defaultValue: source,
      keySeparator: false,
      nsSeparator: false,
    });
  }, [i18n, namespace]);
}
