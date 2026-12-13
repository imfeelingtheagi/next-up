'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { Bookmark, CalendarDays, ExternalLink, LoaderCircle, Plus, RotateCcw, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { api } from './desktop-features';
import { movieLabel } from '../local/media.mjs';
import { dateLabel } from './lib/dates';
import type { Recommendation, RecommendationResponse, ReleaseRegion, Show } from './lib/types';

const PAGE_SIZE = 10;
const indianLanguages = new Set(['Assamese','Bengali','Bhojpuri','Gujarati','Hindi','Kannada','Malayalam','Marathi','Odia','Punjabi','Tamil','Telugu','Urdu']);

const platformsFor = (pick: Recommendation) => pick.availability?.map(entry => entry.platform) ?? [pick.platform];

function releaseMarkets(pick: Recommendation) {
  if (!pick.premiereDate) return [pick.year, pick.platform];
  const regions: ReleaseRegion[] = ['US', 'IN'];
  const availability = pick.availability ?? [{ region: pick.region ?? 'US', platform: pick.platform }];
  const markets = regions.flatMap(region => {
    const platforms = availability.filter(entry => entry.region === region).map(entry => entry.platform);
    return platforms.length ? [{ label: region === 'IN' ? 'India' : 'U.S. / global', platforms: platforms.join(', ') }] : [];
  });
  if (markets.length === 1) return [markets[0].label, markets[0].platforms];
  return markets.map(market => market.label + ' (' + market.platforms + ')');
}

import {matchesMood,onServices} from '../local/guide.mjs'
import type {Guide} from './lib/types'
interface Props {
  guide:Guide;
  shows: Show[];
  focusId: number | null;
  onFocus: (id: number | null) => void;
  onAdd: (id: number, name: string) => Promise<boolean>;
  onSaveLater: (id: number, name: string) => Promise<boolean>;
  saved: Show[];
  addingId: number | null;
  Poster: ComponentType<{ show: { name: string; poster: string | null } }>;
}

export function Recommendations({ guide,shows, focusId, onFocus, onAdd, onSaveLater, saved, addingId, Poster }: Props) {
  const [view, setView] = useState<'premieres' | 'similar'>(focusId ? 'similar' : 'premieres');
  const [mood,setMood]=useState('')
  const [media, setMedia] = useState('all');
  const [region, setRegion] = useState<ReleaseRegion | 'all'>('all');
  const premiereView = view === 'premieres';
  const [browse, setBrowse] = useState(true);
  const [platform, setPlatform] = useState('');
  const [language, setLanguage] = useState('');
  const [upcomingLimit, setUpcomingLimit] = useState(PAGE_SIZE);
  const [recentLimit, setRecentLimit] = useState(PAGE_SIZE);
  const [result, setResult] = useState<RecommendationResponse | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<number | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const activeFocus = shows.find(show => show.id === focusId);
  const focusedId = activeFocus?.id ?? null;
  const followedIds = shows.map(show => show.id).join(',');
  const savedIds = saved.map(show => show.id).join(',');

  useEffect(() => {
    if (!followedIds && !premiereView) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const query = new URLSearchParams();
    query.set('media', media);query.set('mood',mood)
    if (focusedId) query.set('show', String(focusedId));
    if (premiereView) query.set('region', region);
    if (retry) query.set('retry', '1');
    setError('');

    async function load() {
      try {
        const response = await fetch(`/api/recommendations?${query}`, {
          cache: 'no-store', signal: controller.signal,
        });
        const data = await response.json() as RecommendationResponse & { error?: string };
        if (!response.ok) throw new Error(data.error || 'Could not load recommendations.');
        if (controller.signal.aborted) return;
        setResult(data);
        query.delete('retry');
        if (data.catalog.syncing) timer = setTimeout(load, premiereView || !data.picks.length ? 1500 : 5000);
        else if (premiereView) timer = setTimeout(load, 30 * 60 * 1000);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Could not load recommendations.');
        }
      }
    }

    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [focusedId, followedIds, savedIds, refresh, retry, premiereView, region, media,mood,guide.onlyMine,guide.services.join(',')]);

  async function saveFeedback(id: number, name: string, rating: 'more' | 'hide' | null) {
    setSaving(id);
    setError('');
    try {
      await api('/api/recommendations/feedback', { id, rating });
      if (rating === 'hide') {
        setResult(current => current ? {
          ...current,
          picks: current.picks.filter(pick => pick.id !== id),
          recent: current.recent?.filter(pick => pick.id !== id),
          browse: current.browse?.filter(pick => pick.id !== id),
          browseRecent: current.browseRecent?.filter(pick => pick.id !== id),
        } : current);
      }
      setFeedbackMessage(rating === 'hide' ? `Hidden: ${name}` :
        rating === 'more' ? `For You will favor titles like ${name}.` : `Feedback cleared for ${name}.`);
      setRefresh(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save feedback.');
    } finally {
      setSaving(null);
    }
  }

  const followed = new Set(shows.map(show => show.id));
  const savedForLater = new Set(saved.map(show => show.id));
  const tracked = (id: number) => followed.has(id) || savedForLater.has(id);
  const filmView = media === 'movie';
  const allReleases = premiereView ? [...(result?.browse ?? []), ...(result?.browseRecent ?? [])] : result?.picks ?? [];
  const services = [...new Set(allReleases.flatMap(platformsFor))].sort();
  const languages = [...new Set(allReleases.filter(pick => !platform || platformsFor(pick).includes(platform))
    .flatMap(pick => pick.language ? [pick.language] : []))].sort();
  const matchesFilters = (pick: Recommendation) => {
    if((guide.onlyMine&&!onServices(pick,guide.services))||!matchesMood(pick,mood))return false
    if (!premiereView && !filmView) return true;
    if (platform && !platformsFor(pick).includes(platform)) return false;
    if (language === 'Indian languages') return indianLanguages.has(pick.language ?? '');
    return !language || pick.language === language;
  };
  const browsing = premiereView && (browse || !shows.length);
  const picks = (browsing ? result?.browse ?? [] : (result?.picks ?? []).filter(pick => !tracked(pick.id))).filter(matchesFilters);
  const recent = (browsing ? result?.browseRecent ?? [] : (result?.recent ?? []).filter(pick => !tracked(pick.id))).filter(matchesFilters);
  function resetLimits() {
    setUpcomingLimit(PAGE_SIZE);
    setRecentLimit(PAGE_SIZE);
  }
  const catalogError = result?.catalog.error;
  const syncing = Boolean(result?.catalog.syncing);

  function card(pick: Recommendation, released = false) {
    const sources = pick.releaseSources ?? [{ name: pick.source ?? 'TVmaze', url: pick.sourceUrl }];
    return <article className="recommendation-card" key={[pick.id, pick.premiereDate, pick.releaseSeason].join(':')}>
      <div className="recommendation-poster"><Poster show={pick} /></div>
      <div className="recommendation-copy">
        {pick.anchorName && <p className="recommendation-reason">
          Because you {pick.anchorKind === 'liked' ? 'liked' : 'follow'} {pick.anchorName} · {pick.reason}
        </p>}
        <h2>{pick.name}</h2>
        {pick.premiereDate && <p className="recommendation-date"><CalendarDays size={14} />
          {pick.returning ? (pick.releaseSeason ? 'Season ' + pick.releaseSeason + ' · ' : 'New season · ') : ''}
          {pick.mediaType === 'movie' ? movieLabel(pick) : released ? 'Premiered' : 'Premieres'} <time dateTime={pick.premiereDate}>
            {dateLabel(pick.premiereDate, { month: 'short', day: 'numeric', year: 'numeric' })}
          </time>
        </p>}
        <p className="recommendation-meta">
          {[pick.mediaType === 'movie' ? 'Movie' : 'Series', ...releaseMarkets(pick), pick.language, ...pick.genres.slice(0, 2)].filter(Boolean).join(' · ')}
        </p>
        {pick.summary && <p className="recommendation-summary">{pick.summary}</p>}
        <div className="recommendation-sources">
          {sources.map(source => <a key={source.url} className="text-link" href={source.url} target="_blank" rel="noreferrer"
            aria-label={source.name + ' details for ' + pick.name}>{source.name} <ExternalLink size={12} /></a>)}
        </div>
      </div>
      <div className="recommendation-actions">
        {followed.has(pick.id) ? <span className="recommendation-tracked">In library</span> :
        <button className="small-button recommendation-add" disabled={addingId !== null} aria-label={`Add ${pick.name}`} onClick={async () => {
          if (await onAdd(pick.id, pick.name)) setRefresh(value => value + 1);
        }}>{addingId === pick.id ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />} Add</button>}
        {savedForLater.has(pick.id) && !followed.has(pick.id) ? <span className="recommendation-tracked">Saved for Later</span> :
          !followed.has(pick.id) && <button className="small-button" disabled={addingId !== null} aria-label={`Save for later · ${pick.name}`}
            onClick={() => onSaveLater(pick.id, pick.name)}><Bookmark size={14} /> Save for Later</button>}
        <button className="small-button" disabled={saving !== null} aria-pressed={Boolean(pick.preferred || result?.preferredIds?.includes(pick.id))}
          aria-label={`More like this · ${pick.name}`} onClick={() => saveFeedback(pick.id, pick.name, (pick.preferred || result?.preferredIds?.includes(pick.id)) ? null : 'more')}>
          <ThumbsUp size={14} /> More like this
        </button>
        <button className="small-button" disabled={saving !== null} aria-label={`Not interested in ${pick.name}`}
          onClick={() => saveFeedback(pick.id, pick.name, 'hide')}><ThumbsDown size={14} /> Not interested</button>
      </div>
    </article>;
  }

  return <section className="recommendations" aria-label="Recommendations">
    <div className="lineup moods" role="group" aria-label="What are you in the mood for?">{Object.entries({'':'All moods',funny:'Funny',thriller:'Thriller','sci-fi':'Sci-fi',bollywood:'Light Bollywood',short:'Under 2 hours',binge:'Complete series',acclaimed:'Highly rated'}).map(([key,name])=><button className="chip" aria-pressed={mood===key} key={key} onClick={()=>{setMood(key);resetLimits();if(key==='binge')setView('similar')}}>{name}</button>)}</div>
    <div className="recommendation-views" role="group" aria-label="Recommendation view">
      <button type="button" aria-pressed={premiereView} onClick={() => {
        if (!premiereView) { resetLimits(); setResult(null); setRetry(0); setView('premieres'); }
      }}><CalendarDays size={15} /> New premieres</button>
      <button type="button" aria-pressed={!premiereView} onClick={() => {
        if (premiereView) { resetLimits(); setResult(null); setRetry(0); setView('similar'); }
      }}><Sparkles size={15} /> Similar titles</button>
    </div>
    {premiereView && shows.length > 0 && <div className="recommendation-sort" role="group" aria-label="Release selection">
      <button type="button" aria-pressed={browse} onClick={() => { setBrowse(true); resetLimits(); }}>All releases</button>
      <button type="button" aria-pressed={!browse} onClick={() => { setBrowse(false); resetLimits(); }}>Top matches</button>
    </div>}
    <div className="recommendation-toolbar">
      <label>Format <select aria-label="Recommendation format" value={media} onChange={event => {
        setResult(null);
        setMedia(event.target.value);
        if (event.target.value === 'movie') setRegion('IN');
        else if (filmView) setRegion('all');
        setRetry(0);
        setPlatform('');
        setLanguage('');
        resetLimits();
      }}>
        <option value="all">Shows &amp; movies</option>
        <option value="tv">TV shows</option>
        <option value="movie">Movies · India OTT</option>
      </select></label>
      {premiereView && media !== 'movie' && <label>Region <select aria-label="Premiere region" value={region} onChange={event => {
        setResult(null);
        setRetry(0);
        setRegion(event.target.value as ReleaseRegion | 'all');
        setPlatform('');
        setLanguage('');
        resetLimits();
      }}>
        <option value="all">U.S. &amp; India</option>
        <option value="US">U.S. / global</option>
        <option value="IN">India</option>
      </select></label>}
      {(premiereView || filmView) && <label>Platform <select aria-label="Release platform" value={platform} onChange={event => {
        setPlatform(event.target.value);
        setLanguage('');
        resetLimits();
      }}>
        <option value="">All platforms</option>
        {platform && !services.includes(platform) && <option>{platform}</option>}
        {services.map(service => <option key={service}>{service}</option>)}
      </select></label>}
      {(filmView || (premiereView && region !== 'US')) && <label>Language <select aria-label="Release language" value={language} onChange={event => {
        setLanguage(event.target.value);
        resetLimits();
      }}>
        <option value="">All languages</option>
        <option>Indian languages</option>
        {language && language !== 'Indian languages' && !languages.includes(language) && <option>{language}</option>}
        {languages.map(value => <option key={value}>{value}</option>)}
      </select></label>}
      {(!premiereView || !browsing) && <label>Based on <select aria-label="Base recommendations on" value={focusedId ?? ''}
        onChange={event => {
          setResult(null);
          setFeedbackMessage('');
          setRetry(0);
          resetLimits();
          onFocus(event.target.value ? Number(event.target.value) : null);
        }}>
        <option value="">All followed titles</option>
        {[...shows].sort((a, b) => a.name.localeCompare(b.name)).map(show =>
          <option key={show.id} value={show.id}>{show.name}</option>)}
      </select></label>}
      {syncing && <span className="recommendation-sync"><LoaderCircle size={14} className="spin" /> {premiereView ? 'Checking release sources' : 'Updating catalog'}</span>}
      {Boolean(result?.hidden.length) && <button className="text-link" aria-expanded={showHidden}
        onClick={() => setShowHidden(value => !value)}>Hidden titles ({result?.hidden.length})</button>}
    </div>
    {feedbackMessage && <p className="recommendation-feedback" role="status">{feedbackMessage}</p>}
    {(error || catalogError) && <div className="notice" role="alert">
      <span>{error || catalogError}</span><button onClick={() => setRetry(value => value + 1)}>Retry</button>
    </div>}
    {showHidden && Boolean(result?.hidden.length) && <div className="recommendation-hidden">
      <h2>Hidden titles</h2>
      {result?.hidden.map(show => <div key={show.id}><span>{show.name}</span>
        <button className="text-link" disabled={saving !== null} onClick={() => saveFeedback(show.id, show.name, null)}>
          <RotateCcw size={13} /> Show again
        </button></div>)}
    </div>}
    {premiereView ? <>
      <section className="recommendation-section" aria-label="Coming soon">
        <h2>Coming soon {picks.length > 0 && <span>{picks.length} releases</span>}</h2>
        {picks.length ? <div className="recommendation-list">{picks.slice(0, upcomingLimit).map(pick => card(pick))}</div> :
          <p className="recommendation-note">{syncing || (!result && !error) ? 'Checking for releases…' :
            catalogError || error ? 'No upcoming matches in the saved dates.' :
            browsing ? 'No dated releases for these filters yet.' : 'No matching releases with a date yet.'}</p>}
        {picks.length > upcomingLimit && <button className="small-button recommendation-more" onClick={() => setUpcomingLimit(limit => limit + PAGE_SIZE)}>
          Show more upcoming releases
        </button>}
      </section>
      {recent.length > 0 && <section className="recommendation-section" aria-label="Recently premiered">
        <h2>Recently premiered <span>Past 60 days · {recent.length} releases</span></h2>
        <div className="recommendation-list">{recent.slice(0, recentLimit).map(pick => card(pick, true))}</div>
        {recent.length > recentLimit && <button className="small-button recommendation-more" onClick={() => setRecentLimit(limit => limit + PAGE_SIZE)}>
          Show more recent releases
        </button>}
      </section>}
      {region !== 'US' && <p className="recommendation-credit">India dates include <a href="https://ottweek.com/" target="_blank" rel="noreferrer">OTTweek</a> and provider announcements. Additional posters from <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">TMDB</a>.</p>}
    </> : !shows.length ? <div className="feature-empty"><Sparkles size={30} /><h2>Follow a show or movie to get recommendations</h2>
      <p>Next Up uses your library to find titles with a similar premise.</p></div> : picks.length ? <>
      <div className="recommendation-list">{picks.slice(0, filmView ? upcomingLimit : picks.length).map(pick => card(pick))}</div>
      {filmView && picks.length > upcomingLimit && <button className="small-button recommendation-more"
        onClick={() => setUpcomingLimit(value => value + PAGE_SIZE)}>Show more movies</button>}
    </> :
      <div className="feature-empty">
        {syncing || (!result && !error) ? <LoaderCircle className="spin" size={27} /> : <Sparkles size={27} />}
        <h2>{syncing || (!result && !error) ? 'Finding recommendations' : 'No matches yet'}</h2>
        <p>{syncing ? 'Picks will appear as the catalog downloads.' :
          filmView && (platform || language) ? 'Try another platform or language.' :
          activeFocus ? `Try all followed titles to find more matches beyond ${activeFocus.name}.` :
          'Follow a few different titles to give Next Up more to match against.'}</p>
      </div>}
  </section>;
}
