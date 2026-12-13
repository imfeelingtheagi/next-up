import { releaseEntries } from '../../local/media.mjs';
import type { Show, Episode } from './types';
export const usToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export const showToday = (show: Show, usDate: string, now = new Date()) => show.region === 'IN'
  ? new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
  : usDate;
export const dayDate = (date: string) => new Date(`${date}T12:00:00Z`);
export const dateLabel = (date: string, options: Intl.DateTimeFormatOptions = {month:'short',day:'numeric'}) => dayDate(date).toLocaleDateString('en-US', { ...options, timeZone:'UTC' });
export const daysAway = (date: string, today: string) => Math.round((dayDate(date).getTime()-dayDate(today).getTime())/86400000);
export const nextEpisode = (show: Show, today: string): Episode | undefined => {
  const local = showToday(show, today);
  return releaseEntries(show).find(e=>e.date >= local);
};
export const premiereLabel = (e: Episode) => e.season === 0 ? 'New season premiere' : 'Season ' + e.season + ' premiere';
export const episodeCode = (e: Episode) => e.movie ? 'Movie' : e.premiereOnly ? premiereLabel(e) : `S${String(e.season).padStart(2,'0')} · E${String(e.number ?? '—').padStart(2,'0')}`;
export function showState(show: Show, today: string) {
  if (show.mediaType === 'movie') {
    if (show.watch?.watched.includes('movie')) return { label: 'Watched', kind: 'watched' };
    if (show.dates?.subscription ? show.dates.subscription<=showToday(show,today):show.streaming?.length) return {label:'Streaming now',kind:'live'};
    if (!show.premiereDate) return { label: 'OTT date TBA', kind: 'waiting' };
    if (show.premiereDate > showToday(show, today)) return { label: 'Coming soon', kind: 'soon' };
    return { label: show.access === 'rental' ? 'Rental released' : 'On OTT', kind: 'live' };
  }
  if(show.seasonOverride?.status==='cancelled')return {label:'Cancelled',kind:'cancelled'};
  const next = nextEpisode(show, today);
  today = showToday(show, today);
  if (next) {
    if (next.number === 1) return { label:next.date===today?'Premieres today':'Coming soon', kind:next.date===today?'live':'soon' };
    if (next.date === today) return { label:'New today', kind:'live' };
    return { label:'Airing', kind:'live' };
  }
  if(show.seasonOverride?.status==='renewed'||show.renewalConfirmed)return {label:'Renewed · date TBA',kind:'renewed'};
  return show.status === 'Ended' ? {label:'Series ended',kind:'ended'} : {label:'Return date unannounced',kind:'waiting'};
}
export const relativeDate = (date:string,today:string) => {
  const days=daysAway(date,today);
  return days===0?'Today':days===1?'Tomorrow':days<7?`In ${days} days`:dateLabel(date,{month:'short',day:'numeric',...(date.slice(0,4)!==today.slice(0,4)?{year:'numeric'}:{})});
};

export function servicesFor(show: Show) {
  return show.availability?.map(entry => entry.platform) ?? [show.platform];
}
