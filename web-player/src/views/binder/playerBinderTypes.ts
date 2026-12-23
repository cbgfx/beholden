export type Mortal = {
  id: string; name: string; mortalType: "npc" | "player_character";
  species: string | null; gender: string | null; lifeStatus: string | null;
  birthDate: string | null; description: string | null; backstory: string | null;
  age: number | null;
  imageUrl: string | null; imageUpdatedAt: number | null;
  location: string | null; organization: string | null; organizationIcon: string | null;
  position: string | null; positionIcon: string | null;
};
export type BinderCampaign = { id: string; name: string; currentDate: string | null; story: string | null };
export type PlayerBinder = {
  binder: { id: string; name: string; color: string; currentDateSort: number | null };
  linkedMortalId: string;
  mortals: Mortal[];
  campaigns: BinderCampaign[];
  deities: PublicRecord[];
  places: PublicRecord[];
};
export type PublicRecord = { id: string; type: "deity" | "continent" | "country" | "location" | "poi"; name: string; description: string | null; rank: string | null; domains?: string[]; imageUrl: string | null; imageUpdatedAt: number | null; mapUpdatedAt?: number | null; parentName: string | null; icon: string | null };
export type MortalFilters = { position: string[]; organization: string[]; location: string[]; species: string[]; gender: string[]; status: string[] };
export const emptyFilters = (): MortalFilters => ({ position: [], organization: [], location: [], species: [], gender: [], status: [] });
export type MortalSortKey = "name" | "position" | "organization" | "location" | "species" | "age" | "gender" | "status";
