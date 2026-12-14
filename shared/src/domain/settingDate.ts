/** Calendar years are identifiers, not quantities. Preserve prose dates and era labels. */
export function settingDateText(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  return /^[-+]?\d{1,3}(?:,\d{3})+$/.test(text) ? text.replaceAll(",", "") : text;
}

export function settingAge(mortal: { age?: number | null; birthDate: string | null; deathDate?: string | null }, currentDate: number | null): number | null {
  if (mortal.age != null) return mortal.age;
  const birthDate = settingDateText(mortal.birthDate);
  const born = birthDate === null ? NaN : Number(birthDate);
  const deathDate = settingDateText(mortal.deathDate);
  const end = deathDate !== null ? Number(deathDate) : currentDate;
  return Number.isFinite(born) && end !== null && Number.isFinite(end) ? Math.max(0, end - born) : null;
}
