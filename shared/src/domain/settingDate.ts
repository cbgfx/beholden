/** Calendar years are identifiers, not quantities. Preserve prose dates and era labels. */
export function settingDateText(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  return /^[-+]?\d{1,3}(?:,\d{3})+$/.test(text) ? text.replaceAll(",", "") : text;
}
