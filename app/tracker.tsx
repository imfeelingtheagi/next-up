'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownUp, ArrowRight, Bookmark, CalendarDays, Check, ChevronRight, CirclePlay, Clock3, ExternalLink, Film, LayoutGrid, LoaderCircle, LockKeyhole, Play, Plus, RefreshCw, Search, Sparkles, Trash2, Tv, X, History, Settings, Download } from 'lucide-react';
import type { Episode, SearchShow, Show, ShowResponse, Preferences, WatchAction } from './lib/types';
import { MovieDetails } from './movie-details';
import { movieLabel, releaseEntries, isMovieId } from '../local/media.mjs';
import { servicesFor, dateLabel, daysAway, episodeCode, premiereLabel, nextEpisode, relativeDate, showState, showToday, usToday } from './lib/dates';

import {ActivityPanel,SettingsPanel,ShowOptions,FilterBar,api,desktop,hasDesktop,saveDownload,type Filters} from './desktop-features';

import { Recommendations } from './recommendations';
import { WatchNext, WatchProgress } from './watch-next';
import { ReleaseCalendar } from './release-calendar';

type Release={show:Show;episode:Episode};
function Poster({show,className=''}:{show:{name:string;poster:string|null};className?:string}) {
  const [failed,setFailed]=useState(false);
  return show.poster && !failed ? <img className={className} src={show.poster} alt={show.name} loading="lazy" onError={()=>setFailed(true)} /> : <div className={`poster-fallback ${className}`}><Film size={30}/><span>{show.name}</span></div>;
}
function Modal({children,onClose,className='',label}:{children:ReactNode;onClose:()=>void;className?:string;label:string}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{dialog?.close();document.body.style.overflow=old;};},[]);
  return <dialog ref={ref} className={className} aria-label={label} onCancel={onClose} onClick={e=>{if(e.target===e.currentTarget)onClose();}}><div className="dialog-inner">{children}</div></dialog>;
}
export default function Tracker() {
  const [data,setData]=useState<ShowResponse|null>(null);
  const [tab,setTab]=useState('overview');
  const [recommendationFocus, setRecommendationFocus] = useState<number | null>(null);
  const [today,setToday]=useState(usToday());
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [error,setError]=useState('');
  const [searchOpen,setSearchOpen]=useState(false);
  const [movieSearch,setMovieSearch]=useState(false);
  const [searchNotice,setSearchNotice]=useState('');
  const [query,setQuery]=useState('');
  const [results,setResults]=useState<SearchShow[]>([]);
  const [searching,setSearching]=useState(false);
  const [searchError,setSearchError]=useState('');
  const [selected,setSelected]=useState<number|null>(null);
  const [busy,setBusy]=useState<number|null>(null);
  const [toast,setToast]=useState<{message:string;undo?:()=>void}|null>(null);
  const [libraryQuery,setLibraryQuery]=useState('');
  const [sort,setSort]=useState('next');
  const [filters,setFilters]=useState<Filters>({media:'all',range:'all',status:'all',platform:'all'});
  const [month,setMonth]=useState(()=>today.slice(0,7));
  const mutationInProgress = useRef(false);
  const loadRevision = useRef(0);
  const refreshPoll=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(refreshPoll.current)clearTimeout(refreshPoll.current);},[]);
  const load=useCallback(async(force=false)=>{
    const revision = ++loadRevision.current;
    setRefreshing(true);setError('');let backgroundPending=false;
    if(refreshPoll.current)clearTimeout(refreshPoll.current);
    try {
      const r=await fetch(`/api/shows${force?'?refresh=1':''}`,{cache:'no-store'});
      const body=await r.json() as ShowResponse & {error?:string};
      if (revision !== loadRevision.current) return;
      if(!r.ok){throw new Error(body.error || 'Could not load your shows.');}
      setData(body);setToday(usToday());backgroundPending=Boolean(body.backgroundRefreshing);
      if(backgroundPending)refreshPoll.current=setTimeout(()=>load(),2500);
    } catch(e){
      if (revision === loadRevision.current) setError(e instanceof Error?e.message:'Could not load your shows.');
    } finally {
      if (revision === loadRevision.current) { setLoading(false);setRefreshing(backgroundPending); }
    }
  },[]);
  useEffect(()=>{if(hasDesktop())desktop('status').then(status=>api('/api/native-ready',status)).catch(e=>setError(`Mac features could not initialize: ${e.message}`));},[]);
  useEffect(()=>{const nav=(e:Event)=>setTab((e as CustomEvent<string>).detail);const select=(e:Event)=>setSelected((e as CustomEvent<number>).detail);window.addEventListener('next-up-tab',nav);window.addEventListener('next-up-show',select);return()=>{window.removeEventListener('next-up-tab',nav);window.removeEventListener('next-up-show',select);};},[]);
  useEffect(()=>{load();const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},30*60*1000);const onVisible=()=>{if(document.visibilityState==='visible'){setToday(usToday());load();}};document.addEventListener('visibilitychange',onVisible);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};},[load]);
  useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(null),8000);return()=>clearTimeout(timer);},[toast]);
  useEffect(()=>{
    setSearchNotice('');
    if(!searchOpen || query.trim().length<2){setResults([]);setSearching(false);setSearchError('');return;}
    const controller = new AbortController();
    setSearching(true);
    setSearchError('');
    setResults([]);
    async function search() {
      try {
        const r = await fetch(`/api/search?media=${movieSearch?'movie':'tv'}&q=${encodeURIComponent(query.trim())}`, {signal:controller.signal});
        const body = await r.json() as {error?:string; results:SearchShow[]; offline?:boolean; syncing?:boolean};
        if (!r.ok) throw new Error(body.error);
        if (controller.signal.aborted) return;
        setResults(body.results);
        setSearchNotice(body.offline ? 'Online movie search is unavailable. Showing local matches.' :
          body.syncing ? 'Checking India OTT dates. You can track a movie while we check.' : '');
        if (body.syncing && !body.offline) timer = setTimeout(search, 2500);
      } catch (error) {
        if (!controller.signal.aborted) setSearchError(error instanceof Error ? error.message : 'Search failed.');
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }
    let timer = setTimeout(search,350);
    return () => { clearTimeout(timer); controller.abort(); };
  },[query,searchOpen,movieSearch]);
  const shows=data?.shows || [];
  const watchLater=data?.watchLater || [];
  const calendarShows = shows.filter(show =>
    (filters.media === 'all' || (show.mediaType ?? 'tv') === filters.media) &&
    (filters.platform === 'all' || servicesFor(show).includes(filters.platform)) &&
    (filters.status === 'all' || showState(show, today).kind === filters.status));
  const eligibleShows = calendarShows.filter(show => {
    if (filters.range === 'all') return true;
    const next = nextEpisode(show, today);
    const local = showToday(show, today);
    return next && (filters.range === 'week' ? daysAway(next.date,local) < 7 : next.date.startsWith(local.slice(0,7)));
  });
  const prefs=data?.preferences;
  async function savePreferences(next:Preferences){await api('/api/preferences',next);await load();if(hasDesktop())await desktop('sync');setToast({message:'Settings saved'});}
  useEffect(()=>{if(tab==='activity'&&(data?.unreadActivity||0)>0)api('/api/activity/read',{}).then(()=>setData(current=>current?{...current,unreadActivity:0}:current)).catch(e=>setError(e.message));},[tab,data?.unreadActivity]);
  const releases=useMemo(()=>eligibleShows.flatMap(show=>releaseEntries(show).filter(episode=>episode.date>=showToday(show,today)).map(episode=>({show,episode}))).sort((a,b)=>a.episode.date.localeCompare(b.episode.date)||a.show.name.localeCompare(b.show.name)),[data,today,filters]);
  const week=releases.filter(r=>daysAway(r.episode.date,showToday(r.show,today))<7);
  const coming=eligibleShows.filter(s=>nextEpisode(s,today)?.number===1 || nextEpisode(s,today)?.movie).sort((a,b)=>nextEpisode(a,today)!.date.localeCompare(nextEpisode(b,today)!.date));
  const hero=releases[0];
  const detail=shows.find(s=>s.id===selected) ?? watchLater.find(s=>s.id===selected);
  const detailFollowed=shows.some(show=>show.id===selected);
  const filteredShows=eligibleShows.filter(s=>s.name.toLowerCase().includes(libraryQuery.toLowerCase())).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):(nextEpisode(a,today)?.date || '9999').localeCompare(nextEpisode(b,today)?.date || '9999') || a.name.localeCompare(b.name));
  async function mutate(id:number,remove=false,nameOverride?:string) {
    if (mutationInProgress.current) return false;
    mutationInProgress.current = true;
    setBusy(id);setError('');
    try {
      const r=await fetch('/api/shows',{method:remove?'DELETE':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});
      const body=await r.json() as {error?:string};if(!r.ok)throw new Error(body.error);
      const name=nameOverride || shows.find(s=>s.id===id)?.name || results.find(s=>s.id===id)?.name || 'Show';
      if(remove)setSelected(null);
      await load();setToast({message:remove?`${name} removed`:`${name} added to your library`,...(remove?{undo:()=>{void mutate(id,false,name);}}:{})});
      return true;
    }catch(e){(searchOpen ? setSearchError : setError)(e instanceof Error?e.message:'Could not save changes.');return false;}
    finally{mutationInProgress.current=false;setBusy(null);}
  }
  function openSearch(){setMovieSearch(filters.media==='movie');setQuery('');setResults([]);setSearchOpen(true);}
  async function saveWatch(action: WatchAction, name: string) {
    if (mutationInProgress.current) return false;
    mutationInProgress.current = true;
    setBusy(action.id);
    setError('');
    try {
      await api('/api/watch', action);
      await load();
      const messages = {
        'save-later': `${name} saved for later`,
        'remove-later': `${name} removed from Saved for Later`,
        start: isMovieId(action.id) ? `Tracking ${name}` : `Tracking seasons for ${name}`,
        movie: action.action === 'movie' && action.watched ? `${name} marked watched` : `${name} marked unwatched`,
        'caught-up': `Caught up on ${name}`,
        episode: action.action === 'episode' && !action.watched ? 'Episode marked unwatched' : 'Episode marked watched',
        through: `Progress saved for ${name}`,
        season: action.action === 'season' && action.watched === false
          ? `Season ${action.season} marked unwatched`
          : 'Released episodes marked watched',
      };
      const undo = (action.action === 'episode' || action.action === 'movie') && action.watched
        ? () => { void saveWatch({ ...action, watched: false }, name); }
        : undefined;
      setToast({ message: messages[action.action], undo });
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Couldn’t save progress.';
      if (searchOpen) setSearchError(message);
      else setError(message);
      return false;
    } finally {
      setBusy(null);
      mutationInProgress.current = false;
    }
  }
  const soonCard=(show:Show)=>{const e=nextEpisode(show,today)!;return <button className="horizon-card" key={show.id} onClick={()=>setSelected(show.id)}><Poster show={show}/><div><span className="eyebrow accent">{e.movie ? movieLabel(show).toUpperCase() : 'SEASON '+e.season+' IS COMING'}</span><h3>{show.name}</h3><span>{dateLabel(e.date,{month:'short',day:'numeric',year:'numeric'})} · {relativeDate(e.date,showToday(show,today))}</span></div><ArrowRight size={18}/></button>;};
  const releaseRow=(r:Release)=> <button className="release-row" key={`${r.show.id}-${r.episode.id}`} onClick={()=>setSelected(r.show.id)}><Poster show={r.show}/><div className="release-info"><h3>{r.show.name}</h3><p>{episodeCode(r.episode)}<span>·</span>{r.episode.name==='TBA'?'Title to be announced':r.episode.name}</p></div><span className="platform">{r.show.platform}</span><div className="release-date"><strong>{relativeDate(r.episode.date,showToday(r.show,today))}</strong><span>{dateLabel(r.episode.date,{weekday:'long',month:'short',day:'numeric'})}</span></div><ChevronRight size={17}/></button>;
  const library=<section className="library section" id="my-shows"><div className="section-heading"><div><span className="eyebrow muted">THE GOOD STUFF, ALL IN ONE PLACE</span><h2>My library <span className="count">{filteredShows.length}</span></h2></div><div className="library-controls"><label className="library-search"><Search size={16}/><input aria-label="Filter my library" placeholder="Find in library" value={libraryQuery} onChange={e=>setLibraryQuery(e.target.value)}/></label><label className="sort-control"><ArrowDownUp size={15}/><select aria-label="Sort library" value={sort} onChange={e=>setSort(e.target.value)}><option value="next">Next release</option><option value="name">A–Z</option></select></label></div></div><div className="show-grid">{filteredShows.map(show=>{const next=nextEpisode(show,today);const state=showState(show,today);return <article className="show-card" key={show.id}><button className="poster-button" onClick={()=>setSelected(show.id)} aria-label={`View ${show.name} release schedule`}><Poster show={show}/><span className={`badge ${state.kind}`}><span/>{state.label}</span><span className="poster-open"><ArrowRight size={20}/></span></button><div className="card-copy"><span className="card-platform">{show.mediaType==='movie' && 'Movie · '}{show.platform}</span><button className="title-button" onClick={()=>setSelected(show.id)}><h3>{show.name}</h3></button><p className={next?.number===1?'coming-date':''}>{show.mediaType==='movie' ? (show.premiereDate ? <><CalendarDays size={13}/>{dateLabel(show.premiereDate)} · {movieLabel(show)}</> : 'Watching for an India OTT date') : next?<><CalendarDays size={13}/>{dateLabel(next.date,{month:'short',day:'numeric',...(next.date.slice(0,4)!==today.slice(0,4)?{year:'numeric'}:{})})}<span>· {next.number===1?`Season ${next.season}`:episodeCode(next)}</span></>:<>Next release date unannounced</>}</p></div><button className="card-remove" onClick={()=>mutate(show.id,true)} disabled={busy!==null} aria-label={`Remove ${show.name}`} title={`Remove ${show.name}`}><Trash2 size={16}/></button></article>;})}<button className="add-card" onClick={openSearch}><span><Plus size={26}/></span><strong>Make room for another.</strong><p>Find your next favorite show or film</p><span className="text-link">Add show or movie <ArrowRight size={15}/></span></button></div>{filteredShows.length===0 && shows.length>0 && <p className="empty-note">No titles match your search and filters.</p>}</section>;
  return <div className="app-shell">
    <aside className="sidebar"><a href="/" className="brand" aria-label="Next Up home"><span className="brand-mark"><CirclePlay size={27}/></span><span>NEXT<span className="brand-light">UP</span><small>YOUR LOCAL GUIDE</small></span></a><div className="sidebar-label">YOUR SPACE</div><nav aria-label="Main navigation">{[{id:'overview',label:'Overview',icon:LayoutGrid},{id:'watch',label:'Watch Next',icon:Play},{id:'calendar',label:'Release calendar',icon:CalendarDays},{id:'shows',label:'My library',icon:Tv},{id:'recommendations',label:'For You',icon:Sparkles},{id:'activity',label:'What changed',icon:History},{id:'settings',label:'Settings',icon:Settings}].map(({id,label,icon:Icon})=><button key={id} className={tab===id?'nav-item active':'nav-item'} onClick={()=>setTab(id)}><Icon size={19}/><span>{label}</span>{id==='shows'&&<span className="nav-count">{shows.length}</span>}{id==='activity'&&Boolean(data?.unreadActivity)&&<span className="nav-count">{data?.unreadActivity}</span>}</button>)}</nav><button className="sidebar-add" onClick={openSearch}><Plus size={18}/>Add show or movie</button><div className="sidebar-bottom"><div className="private-icon"><LockKeyhole size={17}/></div><strong>Your library, on your Mac.</strong><p>Saved privately on this Mac.<br/>Release dates stay up to date.</p><div className="region"><span>🇺🇸 🇮🇳</span> U.S. &amp; India <span className="region-dot"/></div></div></aside>
    <div className="main-shell"><header className="topbar"><div className="mobile-brand"><CirclePlay size={23}/>NEXT UP</div><span className="topbar-date">{dateLabel(today,{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</span><div className="topbar-right"><span className="private-pill"><LockKeyhole size={12}/>Local tracker</span><button className="icon-button" onClick={()=>load(true)} disabled={refreshing} aria-label="Refresh release dates" title="Refresh release dates"><RefreshCw size={17} className={refreshing?'spin':''}/></button><span className="avatar">S</span></div></header>
      <nav className="mobile-nav" aria-label="Mobile navigation">{['overview','watch','calendar','shows','recommendations','activity','settings'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t==='watch'?'Watch Next':t==='calendar'?'Calendar':t==='shows'?'My library':t==='recommendations'?'For You':t==='activity'?'Changes':t==='settings'?'Settings':'Overview'}</button>)}</nav>
      <main><div className="page-heading"><div><div className="eyebrow accent"><span className="tiny-dot"/> YOUR RELEASE GUIDE</div><h1>{tab==='overview'?'Something good is coming.':tab==='watch'?'Watch Next':tab==='calendar'?'Save the date.':tab==='recommendations'?'For You':tab==='activity'?'A new chapter, noted.':tab==='settings'?'Just the way you like it.':'A very good lineup.'}</h1><p>{tab==='overview'?'Upcoming episodes, season returns and India OTT movies.':tab==='watch'?'Check off movies and seasons to see what’s left to watch.':tab==='calendar'?'Past and upcoming releases in your library.':tab==='recommendations'?'Find new shows and movies based on what you follow.':tab==='activity'?'New announcements and changed dates, with a source for every update.':tab==='settings'?'Reminders, startup, calendar exports, and backups of your library.':'Keep your favorites close. We’ll keep an eye on what’s next.'}</p></div><button className="primary-button" onClick={openSearch}><Plus size={18}/>Add show or movie</button></div>
      {['overview','calendar','shows'].includes(tab)&&<FilterBar value={filters} onChange={setFilters} platforms={Array.from(new Set(shows.flatMap(servicesFor))).sort()}/>}
      {error&&<div className="error-banner" role="alert"><span>{error}</span><button onClick={()=>load()}>Try again</button></div>}
      {data && data.refreshFailures>0 && <div className="notice" role="status">Some release dates couldn’t be refreshed. Your last saved dates are shown. <button onClick={()=>load(true)}>Retry</button></div>}
      {loading?<div className="loading-state"><LoaderCircle size={28} className="spin"/><h2>Getting your lineup ready</h2><p>A good show is worth the wait.</p></div>:<>
      {tab==='overview'&&<>
        {hero?<div className="feature-grid"><section className="hero" style={{backgroundImage:`url("${hero.show.backdrop || hero.show.poster || ''}")`}}><div className="hero-shade"/><div className="hero-top"><span className="hero-kicker"><span className="tiny-dot"/>UP NEXT</span><span className="hero-network">{hero.show.platform}</span></div><div className="hero-copy"><div className="hero-genre">{hero.show.genres.join(' / ')}</div><h2>{hero.show.name}</h2><p className="hero-episode">{episodeCode(hero.episode)}<span>·</span>{hero.episode.name==='TBA'?'New episode':hero.episode.name}</p><div className="hero-bottom"><div className="hero-date"><CalendarDays size={20}/><div><strong>{dateLabel(hero.episode.date,{weekday:'long',month:'long',day:'numeric'})}</strong><small>{hero.episode.movie?'India OTT release':hero.episode.number===1?'A new season begins':`Your next episode ${daysAway(hero.episode.date,showToday(hero.show,today))===0?'arrives today':'is almost here'}`}</small></div></div><button className="hero-button" onClick={()=>setSelected(hero.show.id)} aria-label={`View ${hero.show.name} schedule`}><ArrowRight size={21}/></button></div></div><span className="hero-countdown">{daysAway(hero.episode.date,showToday(hero.show,today))===0?'TODAY':`${daysAway(hero.episode.date,showToday(hero.show,today))} DAYS TO GO`}</span></section><section className="horizon"><div className="horizon-heading"><Sparkles size={17}/><span className="eyebrow">ON THE HORIZON</span></div><h2>Worth the wait.</h2><p>Season premieres and movies.</p><div className="horizon-list">{coming.length?coming.slice(0,2).map(soonCard):<div className="horizon-empty"><Clock3 size={27}/><p>We’re watching for new release dates.</p></div>}</div><div className="horizon-footer"><span className="tiny-dot"/>The next chapter is on our radar.</div></section></div>:<div className="empty-state"><Tv size={38}/><h2>{shows.length?'You’re all caught up on release dates.':'Your next favorite belongs here.'}</h2><p>{shows.length?'We’ll show new dates as soon as they’re announced.':'Add a title to start your personal release calendar.'}</p><button className="primary-button" onClick={openSearch}><Plus size={17}/>Add show or movie</button></div>}
        <section className="section week-section"><div className="section-heading"><div><span className="eyebrow muted">A FEW DATES TO LOOK FORWARD TO</span><h2>Next 7 days <span className="count">{week.length}</span></h2></div><button className="text-link" onClick={()=>{setTab('calendar');setMonth(today.slice(0,7));}}>Full calendar <ArrowRight size={16}/></button></div><div className="release-list">{week.length?week.map(releaseRow):<div className="empty-note"><Clock3 size={20}/>A quiet week. Your next announced releases will appear in the calendar.</div>}</div></section>
        {library}
      </>}
      {tab==='watch'&&<WatchNext shows={shows} saved={watchLater} today={today} busy={busy!==null}
        onOpen={setSelected} onSearch={openSearch} onSave={saveWatch} Poster={Poster} />}
      {tab==='shows'&&library}
      {tab==='recommendations'&&<Recommendations shows={shows} focusId={recommendationFocus}
        onFocus={setRecommendationFocus} onAdd={(id,name)=>mutate(id,false,name)}
        onSaveLater={(id,name)=>saveWatch({id,action:'save-later'},name)} saved={watchLater} addingId={busy} Poster={Poster}/>}

      {tab==='activity'&&<ActivityPanel events={data?.activity||[]} onShow={id=>{if(shows.some(s=>s.id===id))setSelected(id);else setToast({message:'This title is no longer in your list.'});}}/>}
      {tab==='settings'&&prefs&&<SettingsPanel prefs={prefs} backups={data?.backups||[]} save={savePreferences} reload={load} onMessage={message=>setToast({message})}/>}

      {tab==='calendar'&&<ReleaseCalendar shows={calendarShows} today={today} month={month}
        range={filters.range} onMonth={setMonth} onOpen={setSelected} Poster={Poster} />}
      </>}
      <footer><span><span className={`tiny-dot ${data?.refreshFailures?'warning-dot':''}`}/>{refreshing?'Checking for new dates…':data?.refreshFailures?'Showing saved dates':'Automatically checks for new dates when you visit'}</span><div><a href="https://www.tvmaze.com" target="_blank" rel="noreferrer">Data & artwork: TVmaze</a><span>·</span><a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA</a><span>·</span><span>U.S. &amp; India release dates</span></div></footer>
      </main>
    </div>
    {searchOpen&&<Modal onClose={()=>setSearchOpen(false)} label="Add show or movie" className="search-dialog"><div className="dialog-heading"><div><span className="eyebrow accent">EXPAND YOUR LINEUP</span><h2>What are you watching?</h2><p>{movieSearch?'Track when a film comes to streaming in India.':'Search for a series by title.'}</p></div><button className="icon-button" onClick={()=>setSearchOpen(false)} aria-label="Close search"><X size={22}/></button></div>
      <div className="recommendation-views search-formats" role="group" aria-label="Search format">
        <button aria-pressed={!movieSearch} onClick={()=>setMovieSearch(false)}><Tv size={15}/>TV shows</button>
        <button aria-pressed={movieSearch} onClick={()=>setMovieSearch(true)}><Film size={15}/>Movies · India OTT</button>
      </div>
      <label className="search-field"><Search size={21}/><input autoFocus aria-label={movieSearch?'Search movies':'Search TV shows'} placeholder={movieSearch?'Search for a movie…':'Search for a TV show…'} value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/>{searching&&<LoaderCircle size={18} className="spin"/>}</label><div className="search-results" aria-live="polite">{searchNotice && <p className="settings-help">{searchNotice}</p>}{searchError?<div className="empty-note">{searchError}</div>:query.trim().length<2?<div className="search-placeholder">{movieSearch ? <><Film size={35}/><h3>Follow a film before it hits OTT.</h3><p>Try Vibe or Ramayana. We’ll keep checking for dates when you add a movie.</p></> : <><Tv size={35}/><h3>There’s always another good show.</h3><p>Search U.S., Indian and global streaming services.</p></>}</div>:searching?<div className="empty-note">Searching the credits…</div>:results.length?results.map(result=>{const added=shows.some(s=>s.id===result.id);const saved=watchLater.some(s=>s.id===result.id);return <div className="search-result" key={result.id}><Poster show={result}/><div><h3>{result.name}</h3><p>{result.year} · {result.platform}</p>{result.mediaType === 'movie' && <p className="movie-search-date">{result.premiereDate ? movieLabel(result) + ' · ' + dateLabel(result.premiereDate, {month:'short',day:'numeric',year:'numeric'}) : 'OTT date unknown'}</p>}<small>{[result.language, ...result.genres].filter(Boolean).join(' · ')}</small></div><button className={added?'small-button added':'small-button'} disabled={added || busy!==null} onClick={()=>mutate(result.id)}>{busy===result.id?<LoaderCircle size={16} className="spin"/>:added?<Check size={16}/>:<Plus size={16}/>} {added?'Added':'Add'}</button><button className="small-button" disabled={busy!==null||saved}
      aria-label={`Save ${result.name} for later`}
      onClick={()=>saveWatch({id:result.id,action:'save-later'},result.name)}>
      <Bookmark size={14}/>{saved?'Saved':'Save for Later'}</button></div>;}):<div className="empty-note">{movieSearch ? 'No movie matches. Try another spelling.' : 'No show matches. Try another title.'}</div>}</div><div className="dialog-footnote"><LockKeyhole size={13}/>Your list is saved on this computer.</div></Modal>}
    {detail&&<Modal onClose={()=>setSelected(null)} label={`${detail.name} release schedule`} className="detail-dialog"><div className="detail-cover" style={{backgroundImage:`url("${detail.backdrop || detail.poster || ''}")`}}><div/><button className="cover-close" onClick={()=>setSelected(null)} aria-label="Close title details"><X size={22}/></button><span className={`badge ${showState(detail,today).kind}`}>{showState(detail,today).label}</span></div><div className="detail-content"><span className="eyebrow accent">{detail.mediaType==='movie' && 'MOVIE · '}{detail.platform} <span>·</span> {detail.genres.join(' / ')}</span><h2>{detail.name}</h2><p className="summary">{detail.summary}</p>{detailFollowed&&<button className="small-button detail-recommendations" onClick={()=>{setRecommendationFocus(detail.id);setSelected(null);setTab('recommendations');}}><Sparkles size={15}/>More like this</button>}
      {detail.mediaType === 'movie' ? <MovieDetails movie={detail} today={showToday(detail,today)} busy={busy!==null} onSave={saveWatch}/> : <>
      <WatchProgress key={detail.id} show={detail} today={showToday(detail,today)} busy={busy!==null} onSave={saveWatch} />
      {nextEpisode(detail,today)?<div className="next-release-box"><CalendarDays size={24}/><div><span>{nextEpisode(detail,today)!.number===1?'COMING SOON':'NEXT RELEASE'}</span><h3>{dateLabel(nextEpisode(detail,today)!.date,{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</h3><p>{episodeCode(nextEpisode(detail,today)!)} · {daysAway(nextEpisode(detail,today)!.date,today)===0?'Today':`${daysAway(nextEpisode(detail,today)!.date,today)} days to go`}</p></div></div>:<div className="next-release-box"><Clock3 size={24}/><div><h3>{detail.status==='Ended'?'The series has ended':'Next season date unannounced'}</h3><p>{detail.status==='Ended'?'We’ll keep this show in your list.':'We’ll keep checking for an announced return.'}</p></div></div>}<div className="detail-section-heading"><h3>Upcoming releases</h3><span>{detail.region==='IN'?'India':'U.S. / global'}</span></div>{detail.episodes.filter(e=>e.date>=today).length?detail.episodes.filter(e=>e.date>=today).map(e=><div className="episode-row" key={e.id}><span className={e.number===1?'accent':''}>{e.number===1?premiereLabel(e):episodeCode(e)}</span><strong>{e.name==='TBA'?'Title to be announced':e.name}</strong><time dateTime={e.date}>{dateLabel(e.date,{month:'short',day:'numeric',...(e.date.slice(0,4)!==today.slice(0,4)?{year:'numeric'}:{})})}</time></div>):<p className="empty-note">No upcoming dates have been announced.</p>}</>}<p className="checked-at">Last checked {new Date(detail.checkedAt).toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:detail.region==='IN'?'Asia/Kolkata':'America/New_York'})}. Dates may change.</p>{prefs&&detailFollowed&&<ShowOptions key={detail.id} show={detail} prefs={prefs} save={savePreferences} onMessage={message=>setToast({message})}/>}<div className="detail-actions">{hasDesktop()&&detailFollowed&&<button className="small-button" onClick={()=>desktop('subscribeCalendar',{show:detail.id}).catch(e=>setError(e.message))}><CalendarDays size={14}/>Subscribe to this {detail.mediaType==='movie'?'movie':'show'}</button>}{detailFollowed&&<button className="small-button" onClick={()=>saveDownload(`/api/calendar?show=${detail.id}`,`next-up-${detail.id}.ics`).catch(e=>setError(e.message))}><Download size={14}/>Export calendar</button>}<a className="small-button" href={detail.sourceUrl} target="_blank" rel="noreferrer">View schedule source <ExternalLink size={14}/></a>{detail.officialUrl&&<a className="text-link" href={detail.officialUrl} target="_blank" rel="noreferrer">Official site <ExternalLink size={13}/></a>}{detailFollowed&&<button className="remove-button" onClick={()=>mutate(detail.id,true)} disabled={busy!==null}><Trash2 size={15}/>Remove {detail.mediaType==='movie'?'movie':'show'}</button>}</div></div></Modal>}
    {toast&&<div className="toast" role="status"><Check size={18}/><span>{toast.message}</span>{toast.undo&&<button onClick={()=>{const undo=toast.undo;setToast(null);undo?.();}} disabled={busy!==null}>Undo</button>}<button className="icon-button" onClick={()=>setToast(null)} aria-label="Dismiss notification"><X size={15}/></button></div>}
  </div>;
}
