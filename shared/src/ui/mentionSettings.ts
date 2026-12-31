import { createContext } from "react";

/** How the `@mention` links inside a page are shown. Set once around a page, not on every note. */
export type MentionSettings = {
  /** The Binder the page belongs to. A link keeps the Binder it was written in, and that may be the
   *  original of a copied or imported one. */
  binderId?: string;
  /** Set in the player app, which has none of the DM's record pages. A mention the player may see is a
   *  button that opens the record on top of the page; any other is plain text, so that nothing tells
   *  a player that a hidden record exists. */
  reader?: { canOpen: (recordId: string) => boolean; open: (recordId: string) => void };
};

/** A mention's address, inside the Binder the page belongs to. Other links stay as they are. */
export function mentionHref(href: string, binderId: string | null | undefined): string {
  return binderId ? href.replace(/^\/binder\/[^/]+/, `/binder/${binderId}`) : href;
}

export const MentionSettingsContext = createContext<MentionSettings>({});
