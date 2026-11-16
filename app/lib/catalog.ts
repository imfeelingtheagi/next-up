import { env } from 'cloudflare:workers';
import seed from '../data/starter-shows.json';
import type { Show, Episode, SearchShow, ShowResponse } from './types';
type RawShow = Record<string, any>;
const DB = () => { if (!env.DB) throw new Error('Database unavailable'); return env.DB; };
const SIX_HOURS = 6 * 60 * 60 * 1000;
const starterIds = [78665,56778,38052,84261,82227];
const seedShows = seed.shows as RawShow[];
const isUs = (s: RawShow) => { const channel = s.webChannel || s.network; return channel && (!channel.country || channel.country.code === 'US'); };
async function tv(path: string) {
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const response = await fetch(`https://api.tvmaze.com${path}`, { cache:'no-store', headers: { Accept:'application/json' }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Schedule provider returned ${response.status}`);
      return await response.json() as any;
    } catch (error) {
      if (attempt===1) throw error;
      await new Promise(resolve=>setTimeout(resolve,500));
    }
  }
}
function normalize(s: RawShow, checkedAt: string): Show {
  const starter = seedShows.find(x=>x.id === s.id);
  const episodes: Episode[] = (s._embedded?.episodes || []).filter((e: any)=> /^\d{4}-\d{2}-\d{2}$/.test(e.airdate || '')).map((e: any)=>({id:e.id,season:e.season,number:e.number,name:e.name || `Episode ${e.number}`,date:e.airdate}));
  for (const season of (s._embedded?.seasons || [])) {
    if (season.premiereDate && !episodes.some(e=>e.season===season.number && e.number===1)) episodes.push({id: -season.id,season:season.number,number:1,name:`Season ${season.number} premiere`,date:season.premiereDate,premiereOnly:true});
  }
  return { id:s.id,name:s.name,summary:(s.summary || '').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&#39;/g,"'"),platform:(s.webChannel || s.network)?.name || 'Network TBA',genres:s.genres || [],poster:starter?.localPoster || s.image?.original || s.image?.medium || null,backdrop:starter?.localBackdrop || null,sourceUrl:s.url,officialUrl:s.officialSite || null,status:s.status || 'Running',checkedAt,episodes:episodes.sort((a,b)=>a.date.localeCompare(b.date)||a.season-b.season||(a.number||0)-(b.number||0)) };
}
async function cacheShow(id: number) {
  const [show,episodes,seasons] = await Promise.all([tv(`/shows/${id}`),tv(`/shows/${id}/episodes`),tv(`/shows/${id}/seasons`)]);
  if (!isUs(show)) throw new Error('This show has no US or global release calendar.');
  const checkedAt = new Date().toISOString();
  const data=normalize({...show,_embedded:{episodes,seasons}},checkedAt);
  await DB().prepare('INSERT INTO show_cache (show_id,data,checked_at) VALUES (?,?,?) ON CONFLICT(show_id) DO UPDATE SET data=excluded.data,checked_at=excluded.checked_at').bind(id,JSON.stringify(data),checkedAt).run();
  return data;
}
async function initialize(userId:string) {
  if (await DB().prepare('SELECT user_id FROM viewers WHERE user_id=?').bind(userId).first()) return;
  const now=new Date().toISOString();
  // Atomic initialization; the final marker preserves an intentionally empty list.
  const statements = seedShows.map(s=> {const data=normalize(s,seed.capturedAt);return DB().prepare('INSERT OR IGNORE INTO show_cache (show_id,data,checked_at) VALUES (?,?,?)').bind(s.id,JSON.stringify(data),seed.capturedAt);});
  statements.push(...starterIds.map(id=>DB().prepare('INSERT OR IGNORE INTO followed_shows (user_id,show_id,added_at) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM viewers WHERE user_id=?)').bind(userId,id,now,userId)));
  statements.push(DB().prepare('INSERT OR IGNORE INTO viewers (user_id,initialized_at) VALUES (?,?)').bind(userId,now));
  await DB().batch(statements);
}
export async function getShows(userId:string, force=false):Promise<ShowResponse> {
  await initialize(userId);
  const result=await DB().prepare('SELECT c.data,c.checked_at FROM followed_shows f JOIN show_cache c ON c.show_id=f.show_id WHERE f.user_id=? ORDER BY f.added_at,f.show_id').bind(userId).all<{data:string;checked_at:string}>();
  const shows=result.results.map(row=>JSON.parse(row.data) as Show);
  let refreshFailures=0;
  for (let i=0;i<shows.length;i+=3) await Promise.all(shows.slice(i,i+3).map(async (show,offset)=>{
    if (Date.now()-Date.parse(show.checkedAt) < (force ? 60000 : SIX_HOURS)) return;
    try { shows[i+offset]=await cacheShow(show.id); } catch { refreshFailures++; }
  }));
  return {shows,refreshFailures,loadedAt:new Date().toISOString()};
}
export async function addShow(userId:string,id:number) {
  await initialize(userId);
  const count=await DB().prepare('SELECT COUNT(*) AS n FROM followed_shows WHERE user_id=?').bind(userId).first<{n:number}>();
  if ((count?.n || 0)>=100) throw new Error('Your list can hold up to 100 shows.');
  const cached=await DB().prepare('SELECT show_id FROM show_cache WHERE show_id=?').bind(id).first();
  if (!cached) await cacheShow(id);
  await DB().prepare('INSERT OR IGNORE INTO followed_shows (user_id,show_id,added_at) VALUES (?,?,?)').bind(userId,id,new Date().toISOString()).run();
}
export async function removeShow(userId:string,id:number) {
  await initialize(userId);
  await DB().prepare('DELETE FROM followed_shows WHERE user_id=? AND show_id=?').bind(userId,id).run();
}
export async function searchShows(query:string):Promise<SearchShow[]> {
  const results=await tv(`/search/shows?q=${encodeURIComponent(query)}`);
  return results.map((r:any)=>r.show).filter(isUs).slice(0,12).map((s:RawShow)=>({id:s.id,name:s.name,platform:(s.webChannel || s.network)?.name || 'Network TBA',year:s.premiered?.slice(0,4) || 'TBA',poster:s.image?.medium || null,genres:s.genres || []}));
}
