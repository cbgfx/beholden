import { ProfileSettings } from "@beholden/shared/ui/ProfileSettings";
import { C } from "@/lib/theme";
import { Button } from "@/ui/Button";
import { Select } from "@/ui/Select";

const theme = {
  colors: { bg: C.bg, text: C.text, muted: C.muted, panelBg: C.panelBg,
    panelBorder: C.panelBorder, accentHighlight: C.accentHl,
    red: C.red, green: C.green },
  radius: { control: 7, panel: 10 },
};
const styles = {
  field: { background: "rgba(0,0,0,0.35)", color: C.text, border: `1px solid ${C.panelBorder}` },
  label: { color: C.muted },
  button: { padding: "8px 14px", fontSize: "var(--fs-medium)" },
  fontFamily: "system-ui, Segoe UI, Arial, sans-serif",
};
export function ProfileView() {
  return <ProfileSettings theme={theme} Button={Button} SelectComponent={Select} styles={styles} />;
}
