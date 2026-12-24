export const LANGUAGE_STORAGE_KEY = "beholden_language";

// Kept as `string` rather than a union so adding a language never requires a type change here —
// the real source of truth for "what languages exist" is the set of locale folders on disk.
export type Language = string;

export type LoadLanguage = (lang: string) => Promise<Record<string, object>>;

export interface TranslateOptions {
  ns?: string | string[];
  defaultValue?: string;
  keySeparator?: string | false;
  nsSeparator?: string | false;
  [key: string]: unknown;
}

export interface I18nInstance {
  readonly language: string;
  readonly options: {
    defaultNS: string;
    fallbackLng: string;
    supportedLngs: string[];
  };
  t(key: string, options?: TranslateOptions): string;
  on(event: "languageChanged", listener: (lng: string) => void): void;
  off(event: "languageChanged", listener: (lng: string) => void): void;
  hasResourceBundle(lng: string, ns: string): boolean;
  addResourceBundle(lng: string, ns: string, bundle: object, deep?: boolean, overwrite?: boolean): void;
  changeLanguage(lng: string): Promise<void>;
}

const INTERPOLATION_RE = /{{\s*([^}\s]+)\s*}}/g;

export function interpolateTemplate(template: string, values?: Record<string, unknown>): string {
  if (!values || !template.includes("{{")) return template;
  return template.replace(INTERPOLATION_RE, (match, key: string) => {
    const val = values[key];
    return val === undefined || val === null ? match : String(val);
  });
}

function lookupKey(bundle: Record<string, unknown>, key: string, keySeparator: string | false): string | undefined {
  const direct = bundle[key];
  if (typeof direct === "string") return direct;
  if (keySeparator === false) return undefined;
  const parts = key.split(keySeparator);
  let cur: unknown = bundle;
  for (const part of parts) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === "string" ? cur : undefined;
}

function mergeDeep(target: Record<string, unknown>, source: Record<string, unknown>, overwrite: boolean): Record<string, unknown> {
  const out = { ...target };
  for (const [k, v] of Object.entries(source)) {
    const existing = out[k];
    if (v && typeof v === "object" && !Array.isArray(v) && existing && typeof existing === "object" && !Array.isArray(existing)) {
      out[k] = mergeDeep(existing as Record<string, unknown>, v as Record<string, unknown>, overwrite);
    } else if (overwrite || !(k in out)) {
      out[k] = v;
    }
  }
  return out;
}

function createI18nInstance(config: {
  defaultNS: string;
  defaultLanguage: string;
  defaultResources: Record<string, object>;
  supportedLngs: string[];
}): I18nInstance {
  let currentLanguage = config.defaultLanguage;
  const listeners = new Set<(lng: string) => void>();
  const resources = new Map<string, Map<string, Record<string, unknown>>>();

  const options = {
    defaultNS: config.defaultNS,
    fallbackLng: config.defaultLanguage,
    supportedLngs: [...config.supportedLngs],
  };

  function getLangMap(lng: string): Map<string, Record<string, unknown>> {
    let map = resources.get(lng);
    if (!map) {
      map = new Map();
      resources.set(lng, map);
    }
    return map;
  }

  for (const [ns, bundle] of Object.entries(config.defaultResources)) {
    getLangMap(config.defaultLanguage).set(ns, bundle as Record<string, unknown>);
  }

  return {
    get language() {
      return currentLanguage;
    },
    options,
    t(key: string, opts?: TranslateOptions): string {
      const nsOpt = opts?.ns;
      const namespaces = Array.isArray(nsOpt) ? nsOpt : nsOpt ? [nsOpt] : [options.defaultNS];
      const keySep = opts?.keySeparator === undefined ? "." : opts.keySeparator;
      const langs = currentLanguage === options.fallbackLng
        ? [currentLanguage]
        : [currentLanguage, options.fallbackLng];

      for (const lng of langs) {
        const langMap = resources.get(lng);
        if (!langMap) continue;
        for (const ns of namespaces) {
          const bundle = langMap.get(ns);
          if (!bundle) continue;
          const found = lookupKey(bundle, key, keySep);
          if (found !== undefined) return interpolateTemplate(found, opts);
        }
      }
      return interpolateTemplate(opts?.defaultValue ?? key, opts);
    },
    on(_event, listener) {
      listeners.add(listener);
    },
    off(_event, listener) {
      listeners.delete(listener);
    },
    hasResourceBundle(lng, ns) {
      return resources.get(lng)?.has(ns) ?? false;
    },
    addResourceBundle(lng, ns, bundle, deep = false, overwrite = false) {
      const langMap = getLangMap(lng);
      const existing = langMap.get(ns);
      if (existing && deep) {
        langMap.set(ns, mergeDeep(existing, bundle as Record<string, unknown>, overwrite));
      } else if (!existing || overwrite) {
        langMap.set(ns, bundle as Record<string, unknown>);
      }
    },
    async changeLanguage(lng) {
      if (currentLanguage === lng) return;
      currentLanguage = lng;
      for (const listener of [...listeners]) {
        listener(lng);
      }
    },
  };
}

// Coalesce concurrent loads per instance. Successful bundles stay in its resource store.
const pendingLoads = new WeakMap<I18nInstance, Map<string, Promise<void>>>();
const requests = new WeakMap<I18nInstance, number>();

export async function applyLanguage(instance: I18nInstance, loadLanguage: LoadLanguage, lang: string): Promise<void> {
  const supported = instance.options.supportedLngs;
  if (Array.isArray(supported) && !supported.includes(lang)) return;
  const request = (requests.get(instance) ?? 0) + 1;
  requests.set(instance, request);
  let loads = pendingLoads.get(instance);
  if (!loads) { loads = new Map(); pendingLoads.set(instance, loads); }
  if (!instance.hasResourceBundle(lang, instance.options.defaultNS)) {
    let pending = loads.get(lang);
    if (!pending) {
      pending = loadLanguage(lang).then((bundles) => {
        for (const [ns, bundle] of Object.entries(bundles)) {
          instance.addResourceBundle(lang, ns, bundle, true, true);
        }
      }).finally(() => loads.delete(lang));
      loads.set(lang, pending);
    }
    await pending;
  }
  if (requests.get(instance) === request) await instance.changeLanguage(lang);
}

function detectInitialLanguage(storageKey: string, supportedLngs: string[], defaultLanguage: string): string {
  let stored: string | null = null;
  try { stored = typeof localStorage !== "undefined" ? localStorage.getItem(storageKey) : null; } catch { /* Storage may be disabled. */ }
  if (stored && supportedLngs.includes(stored)) return stored;

  const browserLang = typeof navigator !== "undefined" ? navigator.language.slice(0, 2) : defaultLanguage;
  if (supportedLngs.includes(browserLang)) return browserLang;

  return defaultLanguage;
}

let defaultI18nInstance: I18nInstance | null = null;

export function getDefaultI18n(): I18nInstance | null {
  return defaultI18nInstance;
}

export function initI18n({ defaultNS, defaultLanguage, defaultResources, supportedLngs, loadLanguage, storageKey = LANGUAGE_STORAGE_KEY }: {
  defaultNS: string;
  defaultLanguage: string;
  defaultResources: Record<string, object>;
  supportedLngs: string[];
  loadLanguage: LoadLanguage;
  storageKey?: string;
}): I18nInstance {
  // Each application owns its resources, including when both are mounted in one test process.
  const i18n = createI18nInstance({ defaultNS, defaultLanguage, defaultResources, supportedLngs });
  defaultI18nInstance = i18n;

  const initialLang = detectInitialLanguage(storageKey, supportedLngs, defaultLanguage);
  if (initialLang !== defaultLanguage) {
    // Renders in the default language first, then swaps in the detected/stored language once
    // its bundle downloads — a brief flash for non-default-language users, never a blank/loading
    // screen, and instant for everyone once a language has been loaded once this session.
    void applyLanguage(i18n, loadLanguage, initialLang).catch(() => { /* Keep the bundled English UI available offline. */ });
  }

  return i18n;
}
