// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BinderPlayersWorkspace } from "./BinderPlayersWorkspace";

const mock = vi.hoisted(() => ({
  mortals: vi.fn(),
  options: vi.fn(),
  translate: (s: string) => s,
}));

vi.mock("@beholden/shared/i18n/useUiTranslation", () => ({
  useUiTranslation: () => mock.translate,
  useUiMessages: () => mock.translate,
}));
vi.mock("@/services/api", () => ({ resolveAssetUrl: (s: string) => s }));
vi.mock("@/services/binderMortalApi", () => ({
  fetchBinderMortals: mock.mortals,
  fetchMortalOptions: mock.options,
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("displays, sorts, and resolves Class for unlinked PC Mortals and characterId-grouped multi-campaign players", async () => {
  mock.mortals.mockResolvedValue([
    {
      id: "m-al",
      name: "Al Batros",
      mortalType: "player_character",
      className: "Cleric",
      characterId: null,
      player: null,
      birthDate: null,
      deathDate: null,
      race: null,
      lifeStatus: "alive",
      organizations: [],
    },
    {
      id: "m-daygon",
      name: "Daygon Nienna",
      mortalType: "player_character",
      className: "Sorcerer",
      characterId: null,
      player: null,
      birthDate: null,
      deathDate: null,
      race: null,
      lifeStatus: "alive",
      organizations: [],
    },
    {
      id: "m-grouped",
      name: "Jonah Stormchaser",
      mortalType: "player_character",
      className: null,
      characterId: "char-jonah",
      // Points to campaign B's player row while mortal-options collapsed onto campaign A's player row.
      player: { id: "player-camp-b", playerName: "Pat", characterName: "Jonah Stormchaser" },
      birthDate: null,
      deathDate: null,
      race: null,
      lifeStatus: "alive",
      organizations: [],
    },
  ]);
  mock.options.mockResolvedValue({
    records: [],
    monsters: [],
    players: [
      {
        id: "player-camp-a",
        characterId: "char-jonah",
        className: "Wizard",
        campaignName: "Camp A, Camp B",
        campaignNames: ["Camp A", "Camp B"],
        playerName: "Pat",
      },
    ],
  });

  const router = createMemoryRouter(
    [{ path: "*", element: <BinderPlayersWorkspace binderId="b1" accent="#38b6ff" binderCurrentDate={2500} /> }],
    { initialEntries: ["/binder/b1/players"] },
  );
  await act(async () => root.render(<RouterProvider router={router} />));
  await act(async () => { await Promise.resolve(); });

  const rowTexts = [...host.querySelectorAll("button")]
    .filter((b) => b.textContent?.includes("Batros") || b.textContent?.includes("Daygon") || b.textContent?.includes("Jonah"))
    .map((b) => b.textContent);

  expect(rowTexts).toHaveLength(3);
  expect(rowTexts.find((t) => t?.includes("Al Batros"))).toContain("Cleric");
  expect(rowTexts.find((t) => t?.includes("Daygon Nienna"))).toContain("Sorcerer");
  expect(rowTexts.find((t) => t?.includes("Jonah Stormchaser"))).toContain("Wizard");

  // Click "Class" sort header (asc -> Cleric, Sorcerer, Wizard; second click desc -> Wizard, Sorcerer, Cleric).
  const sortClassBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith("Class"))!;
  await act(async () => sortClassBtn.click());
  const ascNames = [...host.querySelectorAll("button")]
    .filter((b) => b.textContent?.includes("Batros") || b.textContent?.includes("Daygon") || b.textContent?.includes("Jonah"))
    .map((b) => b.firstElementChild?.getAttribute("title"));
  expect(ascNames).toEqual(["Al Batros", "Daygon Nienna", "Jonah Stormchaser"]);

  await act(async () => sortClassBtn.click());
  const descNames = [...host.querySelectorAll("button")]
    .filter((b) => b.textContent?.includes("Batros") || b.textContent?.includes("Daygon") || b.textContent?.includes("Jonah"))
    .map((b) => b.firstElementChild?.getAttribute("title"));
  expect(descNames).toEqual(["Jonah Stormchaser", "Daygon Nienna", "Al Batros"]);
});
