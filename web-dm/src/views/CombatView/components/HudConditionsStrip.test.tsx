import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { HudConditionsStrip } from "./HudConditionsStrip";

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({ useUiTranslation: () => (key: string) => key }));

it("shows every condition, including one without a dedicated icon", () => {
  const html = renderToStaticMarkup(
    <HudConditionsStrip
      conditions={[{ key: "prone" }, { key: "charmed" }, { key: "blinded" }, { key: "mage_armor" }]}
      onClick={() => {}}
    />,
  );
  expect(html.match(/class="cvCondChip/g)).toHaveLength(4);
  expect(html).toContain(">Mage Armor<");
});
