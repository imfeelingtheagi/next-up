export type Episode = { id: number; season: number; number: number | null; name: string; date: string; premiereOnly?: boolean; announcementUrl?: string };
export type ReleaseRegion = 'US' | 'IN';
export type Show = {
  id: number; name: string; summary: string; platform: string; genres: string[];
  region?: ReleaseRegion | null;
  poster: string | null; backdrop: string | null; sourceUrl: string; officialUrl: string | null;
  status: string; checkedAt: string; episodes: Episode[];
  watch?: WatchState | null;
  renewalConfirmed?: boolean;
  seasonOverride?: {status:'renewed'|'cancelled'|'unknown';sourceUrl:string}|null;
  reminderPreference?: {episodes:boolean;premieres:boolean};
};
export type SearchShow = { id: number; name: string; platform: string; year: string; poster: string | null; genres: string[] };
export type Preferences={reminders:{enabled:boolean;premiereDays:number;episodeDays:number;hour:number};showReminders:Record<string,{episodes:boolean;premieres:boolean}>;showOverrides:Record<string,{status:'renewed'|'cancelled'|'unknown';sourceUrl:string}>};
export type ActivityEvent={id:number;showId:number;showName:string;kind:string;title:string;body:string;oldDate:string|null;newDate:string|null;sourceUrl:string;createdAt:string};
export type BackupItem={name:string;createdAt:string;bytes:number};
export type ShowResponse = { backgroundRefreshing?:boolean; shows: Show[]; watchLater?: Show[]; refreshFailures: number; loadedAt: string; preferences?:Preferences;activity?:ActivityEvent[];unreadActivity?:number;backups?:BackupItem[] };

export type Recommendation = Omit<SearchShow, 'year'> & {
  year: string | null;
  summary: string;
  sourceUrl: string;
  reason?: string;
  anchorName?: string;
  anchorKind?: 'followed' | 'liked';
  preferred?: boolean;
  source?: string;
  availability?: { region: ReleaseRegion; platform: string }[];
  releaseSources?: { name: string; url: string }[];
  returning?: boolean;
  releaseSeason?: number;
  region?: ReleaseRegion;
  language?: string | null;
  premiereDate?: string;
};
export type RecommendationResponse = {
  picks: Recommendation[];
  recent?: Recommendation[];
  browse?: Recommendation[];
  browseRecent?: Recommendation[];
  preferredIds?: number[];
  hidden: { id: number; name: string }[];
  catalog: { count: number; syncing: boolean; error: string | null };
};

export type WatchState = { mode: 'watching' | 'later'; watched: string[] };
export type WatchAction = { id: number } & (
  | { action: 'save-later' | 'remove-later' | 'start' | 'caught-up' }
  | { action: 'episode'; episode: string; watched: boolean }
  | { action: 'through'; episode: string }
  | { action: 'season'; season: number; watched?: boolean }
);
