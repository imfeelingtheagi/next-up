export type Episode = { id: number; season: number; number: number | null; name: string; date: string; premiereOnly?: boolean };
export type Show = {
  id: number; name: string; summary: string; platform: string; genres: string[];
  poster: string | null; backdrop: string | null; sourceUrl: string; officialUrl: string | null;
  status: string; checkedAt: string; episodes: Episode[];
};
export type SearchShow = { id: number; name: string; platform: string; year: string; poster: string | null; genres: string[] };
export type ShowResponse = { shows: Show[]; refreshFailures: number; loadedAt: string };
