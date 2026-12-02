import { cleanWatchState } from './watch-progress.mjs';
import { cleanRecommendationFeedback } from './recommendations.mjs';
export const defaultPreferences={reminders:{enabled:false,premiereDays:7,episodeDays:0,hour:9},showReminders:{},showOverrides:{}};
export const releaseToday=(now=new Date(),region='US')=>new Intl.DateTimeFormat('en-CA',{
  timeZone:region==='IN'?'Asia/Kolkata':'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',
}).format(now);
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
export function cleanPreferences(input={}) {
  const value={...defaultPreferences,...input,reminders:{...defaultPreferences.reminders,...input.reminders}};
  if(typeof value.reminders.enabled!=='boolean'||!Number.isInteger(value.reminders.premiereDays)||value.reminders.premiereDays<0||value.reminders.premiereDays>30||!Number.isInteger(value.reminders.episodeDays)||value.reminders.episodeDays<0||value.reminders.episodeDays>7||!Number.isInteger(value.reminders.hour)||value.reminders.hour<0||value.reminders.hour>23)throw new Error('Invalid reminder settings.');
  const showReminders={},showOverrides={};
  for(const [id,item]of Object.entries(value.showReminders||{})){
    if(!/^\d+$/.test(id)||!item||typeof item.episodes!=='boolean'||typeof item.premieres!=='boolean')throw new Error('Invalid show reminder settings.');
    showReminders[id]={episodes:item.episodes,premieres:item.premieres};
  }
  for(const [id,item]of Object.entries(value.showOverrides||{})){
    if(!/^\d+$/.test(id)||!item||!['renewed','cancelled','unknown'].includes(item.status))throw new Error('Invalid season status.');
    let sourceUrl='';
    if(item.status!=='unknown'){
      try{const url=new URL(item.sourceUrl);if(url.protocol!=='https:')throw 0;sourceUrl=url.href;}catch{throw new Error('Add an HTTPS source link for a confirmed renewal or cancellation.');}
    }
    showOverrides[id]={status:item.status,sourceUrl};
  }
  return {reminders:value.reminders,showReminders,showOverrides};
}
export function changesBetween(previous,next,now=new Date()) {
  const today=releaseToday(now,next.region),changes=[];
  const key=e=>`${e.season}:${e.number??e.id}`;
  const before=new Map(previous.episodes.map(e=>[key(e),e]));
  for(const episode of next.episodes){
    const old=before.get(key(episode));
    if(episode.date<today)continue;
    if(old&&old.date!==episode.date){
      changes.push({key:`date:${key(episode)}:${old.date}:${episode.date}`,kind:'date_changed',title:`${next.name}: release date changed`,body:`${episode.season === 0 ? 'New season' : 'Season ' + episode.season}, episode ${episode.number??'special'} moved from ${old.date} to ${episode.date}.`,oldDate:old.date,newDate:episode.date});
    }else if(!old){
      changes.push({key:`announced:${key(episode)}:${episode.date}`,kind:episode.number===1?'season_announced':'episode_added',title:episode.number===1?`${next.name}: ${episode.season === 0 ? 'new season' : 'season ' + episode.season} announced`:`${next.name}: new episode date`,body:`${episode.number===1?'Season premiere':`${episode.season === 0 ? 'New season' : 'Season ' + episode.season}, episode ${episode.number??'special'}`} announced for ${episode.date}.`,oldDate:null,newDate:episode.date});
    }
  }
  if(previous.status!==next.status)changes.push({key:`status:${previous.status}:${next.status}`,kind:'status_changed',title:`${next.name}: provider status updated`,body:`TVmaze now lists this series as ${next.status}.`,oldDate:null,newDate:null});
  if(previous.renewalConfirmed===false&&next.renewalConfirmed)changes.push({key:'renewal:confirmed',kind:'season_announced',title:`${next.name}: another season listed`,body:'TVmaze lists a further season. A premiere date may still be unannounced.',oldDate:null,newDate:null});
  return changes;
}
export function reminderPlan(shows,preferences,now=new Date()) {
  if(!preferences.reminders.enabled)return [];
  const result=[];
  for(const show of shows){
    const today=releaseToday(now,show.region);
    const custom=preferences.showReminders[show.id]||{episodes:true,premieres:true};
    for(const e of show.episodes){
      if(e.date<today||(e.number===1?!custom.premieres:!custom.episodes))continue;
      const lead=e.number===1?preferences.reminders.premiereDays:preferences.reminders.episodeDays;
      const fire=new Date(`${e.date}T${String(preferences.reminders.hour).padStart(2,'0')}:00:00`);
      fire.setDate(fire.getDate()-lead);
      if(fire<=now)continue;
      result.push({id:`${show.id}-${e.season}-${e.number??e.id}-${e.date}-${lead}-${preferences.reminders.hour}`,showId:show.id,title:e.number===1?`${show.name} returns ${lead===0?'today':`in ${lead} days`}`:`${show.name}: episode ${e.number??''} ${lead===0?'release day':`in ${lead} days`}`,body:`${e.date} · ${show.region==='IN'?'India':'US'} release date · ${show.platform}. Date-only reminder; release time may vary.`,fireAt:fire.toISOString()});
    }
  }
  return result.sort((a,b)=>a.fireAt.localeCompare(b.fireAt)).slice(0,60);
}
const escapeICS=value=>String(value).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
const fold=line=>{let result='',part='';for(const character of line){if(Buffer.byteLength(part+character)>75){result+=part+'\r\n';part=' ';}part+=character;}return result+part;};
export function calendarExport(shows,{now=new Date(),onlyShow=null,pastDays=0}={}){
  const stamp=now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Next Up//Local TV Calendar//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Next Up — TV releases','X-PUBLISHED-TTL:PT1H','REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
  for(const show of shows){if(onlyShow&&show.id!==onlyShow)continue;
    const cutoff=new Date(releaseToday(now,show.region)+'T12:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()-pastDays);
    const earliest=cutoff.toISOString().slice(0,10);
    for(const e of show.episodes){
    if(e.date<earliest)continue;
    const end=new Date(e.date+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+1);
    const source=e.announcementUrl || show.sourceUrl;
    lines.push('BEGIN:VEVENT',`UID:${show.id}-s${e.season}-e${e.number??e.id}@nextup.local`,`DTSTAMP:${stamp}`,`LAST-MODIFIED:${new Date(show.checkedAt).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')}`,`SEQUENCE:${Math.floor(Date.parse(show.checkedAt)/1000)}`,`DTSTART;VALUE=DATE:${e.date.replaceAll('-','')}`,`DTEND;VALUE=DATE:${end.toISOString().slice(0,10).replaceAll('-','')}`,`SUMMARY:${escapeICS(show.name+(e.number===1?` — ${e.season === 0 ? 'New season' : 'Season ' + e.season} premiere`:` — S${e.season} E${e.number??'Special'}`))}`,`DESCRIPTION:${escapeICS(`${e.name}\n${show.platform}\n${show.region==='IN'?'India':'US'} release date. Dates can change. Re-export for updates.\n${source}`)}`,`URL:${escapeICS(source)}`,'END:VEVENT');
  }}
  return lines.concat('END:VCALENDAR').map(fold).join('\r\n')+'\r\n';
}
function validateBackupShows(shows) {
  for(const s of shows){
    if(typeof s.name!=='string'||!s.name||s.name.length>500||typeof s.platform!=='string'||typeof s.status!=='string'||typeof s.summary!=='string'||s.summary.length>50000||!Array.isArray(s.genres)||s.genres.some(g=>typeof g!=='string')||!Array.isArray(s.episodes)||s.episodes.length>20000||!Number.isFinite(Date.parse(s.checkedAt)))throw new Error('Backup contains invalid show data.');
    for(const field of ['poster','backdrop'])if(s[field]!==null&&s[field]!==undefined&&!/^\/posters\/[\w.-]+$/.test(s[field])&&!/^https:\/\/static\.tvmaze\.com\//.test(s[field])&&!/^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(s[field]))throw new Error('Backup contains an unsupported artwork URL.');
    for(const field of ['sourceUrl','officialUrl'])if(s[field]){let url;try{url=new URL(s[field]);}catch{throw new Error('Invalid source link.');}if(url.protocol!=='https:')throw new Error('Source links must use HTTPS.');}
    for(const e of s.episodes){
      if(e.announcementUrl){
        let url;try{url=new URL(e.announcementUrl);}catch{throw new Error('Invalid announcement link.');}
        if(url.protocol!=='https:')throw new Error('Announcement links must use HTTPS.');
      }
      if(!Number.isSafeInteger(e.id)||!Number.isInteger(e.season)||e.season<0||(e.number!==null&&!Number.isInteger(e.number))||!validDate(e.date)||typeof e.name!=='string')throw new Error('Backup contains an invalid episode.');
    }
  }
}

function validateWatchBackup(watch, followedIds) {
  if (watch === undefined) return { saved: [], progress: {} };
  if (!watch || !Array.isArray(watch.saved) || watch.saved.length > 100
    || !watch.progress || typeof watch.progress !== 'object' || Array.isArray(watch.progress)) {
    throw new Error('Invalid Watch Next data in this backup.');
  }
  const validId = id => Number.isSafeInteger(id) && id >= 1 && id <= 10000000;
  const savedIds = new Set(watch.saved.map(show => show?.id));
  if (savedIds.size !== watch.saved.length || [...savedIds].some(id => !validId(id))) {
    throw new Error('Invalid saved show in this backup.');
  }
  validateBackupShows(watch.saved);
  const allowedIds = new Set([...followedIds, ...savedIds]);
  const progress = {};
  const entries = Object.entries(watch.progress);
  if (entries.length > 200) throw new Error('Too many Watch Next entries in this backup.');
  for (const [id, state] of entries) {
    if (!allowedIds.has(Number(id)) || String(Number(id)) !== id) throw new Error('Invalid watch progress show ID.');
    const validated = cleanWatchState(state);
    if ((validated.mode === 'later') !== savedIds.has(Number(id))) throw new Error('Inconsistent Saved for Later data.');
    progress[id] = validated;
  }
  if ([...savedIds].some(id => !progress[id])) throw new Error('Missing progress for a saved show.');
  return { saved: watch.saved, progress };
}

export function validateBackup(input){
  if(!input||![1,2].includes(input.version)||!Array.isArray(input.followedIds)||input.followedIds.length>100||!Array.isArray(input.shows))throw new Error('Choose a valid Next Up backup JSON file.');
  const ids=[...new Set(input.followedIds)];
  if(ids.some(id=>!Number.isSafeInteger(id)||id<1||id>10000000))throw new Error('Backup contains an invalid show ID.');
  const shows=input.shows.filter(s=>ids.includes(s?.id));
  validateBackupShows(shows);
  if(ids.some(id=>!shows.some(s=>s.id===id)))throw new Error('This backup is missing the schedules for one or more followed shows.');
  return {
    version: 2, followedIds: ids, shows,
    preferences: cleanPreferences(input.preferences),
    recommendationFeedback: cleanRecommendationFeedback(input.recommendationFeedback),
    activity: Array.isArray(input.activity) ? input.activity.slice(0, 500) : [],
    watch: validateWatchBackup(input.watch, ids),
  };
}
