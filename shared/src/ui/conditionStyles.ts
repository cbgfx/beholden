/** Friendly effects and concentration should not look like harmful conditions. */
export function conditionBadgeColors(key: string) {
  const color = ["mage_armor", "invisible", "rage"].includes(key) ? "74,222,128"
    : key === "concentration" ? "125,211,252" : "248,113,113";
  return { background: `rgba(${color},0.12)`, border: `1px solid rgba(${color},0.3)`, color: `rgb(${color})` };
}
