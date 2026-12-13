'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownUp,
  ArrowRight,
  Bookmark,
  CalendarDays,
  Check,
  ChevronRight,
  CirclePlay,
  Clock3,
  ExternalLink,
  Film,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Tv,
  X,
  History,
  Settings,
  Download,
} from 'lucide-react';
import type { Episode, SearchShow, Show, ShowResponse, Preferences, WatchAction } from './lib/types';
import { House, PanelLeft, Library, Bell, Compass, BookmarkCheck } from 'lucide-react';
import {
  Home,
  GuideSettings,
  appearance,
  Personal,
  HistoryPage,
  MyServices,
  StatePicker,
  personalStatus,
  Service,
  WatchLink,
} from './guide';
import { onServices, defaultGuide, paused } from '../local/guide.mjs';
import type { Guide } from './lib/types';
import { MovieDetails } from './movie-details';
import { movieLabel, releaseEntries, isMovieId } from '../local/media.mjs';
import {
  servicesFor,
  dateLabel,
  daysAway,
  episodeCode,
  premiereLabel,
  nextEpisode,
  relativeDate,
  showState,
  showToday,
  usToday,
} from './lib/dates';

import {
  ActivityPanel,
  SettingsPanel,
  ShowOptions,
  FilterBar,
  api,
  desktop,
  hasDesktop,
  saveDownload,
  type Filters,
} from './desktop-features';

import { Recommendations } from './recommendations';
import { WatchNext, WatchProgress } from './watch-next';
import { ReleaseCalendar } from './release-calendar';

const tabs = [
  ['overview', 'Home', House],
  ['watch', 'Watchlist', BookmarkCheck],
  ['calendar', 'Calendar', CalendarDays],
  ['recommendations', 'Discover', Compass],
  ['shows', 'My library', Library],
  ['history', 'History', History],
  ['activity', 'Updates', Bell],
  ['settings', 'Settings', Settings],
] as const;
function Poster({ show, className = '' }: { show: { name: string; poster: string | null }; className?: string }) {
  const [failed, setFailed] = useState(false);
  return show.poster && !failed ? (
    <img className={className} src={show.poster} alt="" loading="lazy" onError={() => setFailed(true)} />
  ) : (
    <div className={`poster-fallback ${className}`}>
      <Film size={30} />
      <span>{show.name}</span>
    </div>
  );
}
function Modal({
  children,
  onClose,
  className = '',
  label,
}: {
  children: ReactNode;
  onClose: () => void;
  className?: string;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = old;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-inner">{children}</div>
    </dialog>
  );
}
export default function Tracker() {
  const [data, setData] = useState<ShowResponse | null>(null);
  const [tab, setTab] = useState('overview');
  const [recommendationFocus, setRecommendationFocus] = useState<number | null>(null);
  const [today, setToday] = useState(usToday());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [scope, setScope] = useState('all');
  const [state, setState] = useState('');
  const [context, setContext] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigate = (key: string) => {
    setContext(null);
    setSelected(null);
    setSearchOpen(false);
    if (key === 'search') {
      openSearch();
      return;
    }
    if (key === 'refresh') {
      void load(true);
      return;
    }
    if (key === 'recommendations') setRecommendationFocus(null);
    setState('');
    setTab(key);
  };
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [tab]);
  const [searchNotice, setSearchNotice] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchShow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [sort, setSort] = useState('next');
  const [filters, setFilters] = useState<Filters>({ media: 'all', range: 'all', status: 'all', platform: 'all' });
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const mutationInProgress = useRef(false);
  const loadRevision = useRef(0);
  const refreshPoll = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (refreshPoll.current) clearTimeout(refreshPoll.current);
    },
    [],
  );
  const load = useCallback(async (force = false) => {
    const revision = ++loadRevision.current;
    setRefreshing(true);
    setError('');
    let backgroundPending = false;
    if (refreshPoll.current) clearTimeout(refreshPoll.current);
    try {
      const r = await fetch(`/api/shows${force ? '?refresh=1' : ''}`, { cache: 'no-store' });
      const body = (await r.json()) as ShowResponse & { error?: string };
      if (revision !== loadRevision.current) return;
      if (!r.ok) {
        throw new Error(body.error || 'Could not load your shows.');
      }
      setData(body);
      setToday(usToday());
      backgroundPending = Boolean(body.backgroundRefreshing);
      if (backgroundPending) refreshPoll.current = setTimeout(() => load(), 2500);
    } catch (e) {
      if (revision === loadRevision.current)
        setError(e instanceof Error ? e.message : 'Could not load your shows.');
    } finally {
      if (revision === loadRevision.current) {
        setLoading(false);
        setRefreshing(backgroundPending);
      }
    }
  }, []);
  useEffect(() => {
    if (hasDesktop())
      desktop('status')
        .then((status) => api('/api/native-ready', status))
        .catch((e) => setError(`Mac features could not initialize: ${e.message}`));
  }, []);
  useEffect(() => {
    const nav = (e: Event) => navigate((e as CustomEvent<string>).detail);
    const select = (e: Event) => {
      const id = (e as CustomEvent<number>).detail;
      if (!id) navigate('calendar');
      else {
        setSearchOpen(false);
        setContext(null);
        setSelected(id);
      }
    };
    const keys = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;
      const key = e.key.toLowerCase();
      const dest =
        key === 'k' ? 'search' : key === 'r' ? 'refresh' : key === ',' ? 'settings' : tabs[Number(key) - 1]?.[0];
      if (dest) {
        e.preventDefault();
        navigate(dest);
      }
    };
    window.addEventListener('keydown', keys);
    window.addEventListener('next-up-tab', nav);
    window.addEventListener('next-up-show', select);
    return () => {
      window.removeEventListener('keydown', keys);
      window.removeEventListener('next-up-tab', nav);
      window.removeEventListener('next-up-show', select);
    };
  });
  useEffect(() => {
    load();
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible') load();
      },
      30 * 60 * 1000,
    );
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setToday(usToday());
        load();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    setSearchNotice('');
    if (!searchOpen || query.trim().length < 2) {
      setResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    setSearchError('');
    setResults([]);
    async function search() {
      try {
        const bodies = await Promise.allSettled(
          (scope === 'all' ? ['tv', 'movie'] : [scope]).map(async (media) => {
            const r = await fetch('/api/search?media=' + media + '&q=' + encodeURIComponent(query.trim()), {
              signal: controller.signal,
            });
            if (!r.ok) throw Error('Search unavailable');
            return r.json() as Promise<{ results: SearchShow[]; offline?: boolean; syncing?: boolean }>;
          }),
        );
        if (controller.signal.aborted) return;
        const available = bodies.flatMap((b) => (b.status === 'fulfilled' ? [b.value] : []));
        setResults(
          available
            .flatMap((b) => b.results)
            .sort(
              (a, b) =>
                Number(b.name.toLowerCase() === query.trim().toLowerCase()) -
                Number(a.name.toLowerCase() === query.trim().toLowerCase()),
            ),
        );
        if (available.length < bodies.length || available.some((b) => b.offline))
          setSearchNotice('Some online results are unavailable. Your local library is still searchable.');
        if (available.some((b) => b.syncing && !b.offline)) timer = setTimeout(search, 4000);
      } catch (error) {
        if (!controller.signal.aborted) setSearchError(error instanceof Error ? error.message : 'Search failed.');
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }
    let timer = setTimeout(search, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchOpen, scope]);
  const shows = data?.shows || [];
  const watchLater = data?.watchLater || [];
  const guide: Guide = data?.preferences?.guide || defaultGuide;
  useEffect(() => appearance(guide), [guide]);
  const matches = (s: Show) => !guide.onlyMine || onServices(s, guide.services);
  const visible = shows.filter(matches);
  const matchesState = (s: Show) => !state || personalStatus(s, today) === state;
  const calendarShows = visible.filter(
    (show) =>
      (filters.media === 'all' || (show.mediaType ?? 'tv') === filters.media) &&
      (filters.platform === 'all' || servicesFor(show).includes(filters.platform)) &&
      (filters.status === 'all' || showState(show, today).kind === filters.status),
  );
  const eligibleShows = calendarShows.filter((show) => {
    if (filters.range === 'all') return true;
    const next = nextEpisode(show, today);
    const local = showToday(show, today);
    return (
      next && (filters.range === 'week' ? daysAway(next.date, local) < 7 : next.date.startsWith(local.slice(0, 7)))
    );
  });
  const prefs = data?.preferences;
  async function savePreferences(next: Preferences) {
    await api('/api/preferences', next);
    await load();
    if (hasDesktop()) await desktop('sync');
    setToast({ message: 'Settings saved' });
  }
  useEffect(() => {
    if (tab === 'activity' && (data?.unreadActivity || 0) > 0)
      api('/api/activity/read', {})
        .then(() => setData((current) => (current ? { ...current, unreadActivity: 0 } : current)))
        .catch((e) => setError(e.message));
  }, [tab, data?.unreadActivity]);
  function update(part: Partial<Guide>) {
    if (prefs) savePreferences({ ...prefs, guide: { ...guide, ...part } }).catch((e) => setError(e.message));
  }
  const localResults = [...new Map([...shows, ...watchLater].map((s) => [s.id, s])).values()].filter(
    (s) =>
      query.trim() &&
      (scope === 'all' || scope === (s.mediaType || 'tv')) &&
      [s.name, s.platform, ...s.genres, ...(s.cast || []), ...(s.directors || []), ...(s.creators || [])]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const actionShow = shows.find((s) => s.id === context);
  const detail = shows.find((s) => s.id === selected) ?? watchLater.find((s) => s.id === selected);
  const detailFollowed = shows.some((show) => show.id === selected);
  const filteredShows = eligibleShows
    .filter(matchesState)
    .filter((s) => s.name.toLowerCase().includes(libraryQuery.toLowerCase()))
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name)
        : (nextEpisode(a, today)?.date || '9999').localeCompare(nextEpisode(b, today)?.date || '9999') ||
          a.name.localeCompare(b.name),
    );
  async function mutate(id: number, remove = false, nameOverride?: string) {
    if (mutationInProgress.current) return false;
    mutationInProgress.current = true;
    setBusy(id);
    setError('');
    try {
      const r = await fetch('/api/shows', {
        method: remove ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const body = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(body.error);
      const name =
        nameOverride || shows.find((s) => s.id === id)?.name || results.find((s) => s.id === id)?.name || 'Show';
      if (remove) setSelected(null);
      await load();
      setToast({
        message: remove ? `${name} removed` : `${name} added to your library`,
        ...(remove
          ? {
              undo: () => {
                void mutate(id, false, name);
              },
            }
          : {}),
      });
      return true;
    } catch (e) {
      (searchOpen ? setSearchError : setError)(e instanceof Error ? e.message : 'Could not save changes.');
      return false;
    } finally {
      mutationInProgress.current = false;
      setBusy(null);
    }
  }
  function openSearch() {
    setScope('all');
    setQuery('');
    setResults([]);
    setSearchOpen(true);
  }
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
        episode:
          action.action === 'episode' && !action.watched ? 'Episode marked unwatched' : 'Episode marked watched',
        through: `Progress saved for ${name}`,
        season:
          action.action === 'season' && action.watched === false
            ? `Season ${action.season} marked unwatched`
            : 'Released episodes marked watched',
      };
      const undo =
        (action.action === 'episode' || action.action === 'movie') && action.watched
          ? () => {
              void saveWatch({ ...action, watched: false }, name);
            }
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
  const library = (
    <section className="library section" id="my-shows">
      <div className="section-heading">
        <div>
          <span className="eyebrow muted">TRACKED TITLES</span>
          <h2>
            My library <span className="count">{filteredShows.length}</span>
          </h2>
        </div>
        <div className="library-controls">
          <StatePicker value={state} onChange={setState} />
          <label className="library-search">
            <Search size={16} />
            <input
              aria-label="Filter my library"
              placeholder="Find in library"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
            />
          </label>
          <label className="sort-control">
            <ArrowDownUp size={15} />
            <select aria-label="Sort library" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="next">Next release</option>
              <option value="name">A–Z</option>
            </select>
          </label>
        </div>
      </div>
      <div className="show-grid">
        {filteredShows.map((show) => {
          const next = nextEpisode(show, today);
          const state = showState(show, today);
          return (
            <article
              className="show-card"
              key={show.id}
              onContextMenu={(e) => {
                e.preventDefault();
                setContext(show.id);
              }}
              onKeyDown={(e) => {
                if (e.shiftKey && e.key === 'F10') {
                  e.preventDefault();
                  setContext(show.id);
                }
              }}
            >
              <button
                className="poster-button"
                onClick={() => setSelected(show.id)}
                aria-label={show.name + ' · ' + state.label + ' · View release schedule'}
              >
                <Poster show={show} />
                <span className={`badge ${state.kind}`}>
                  <span />
                  {state.label}
                </span>
                <span className="poster-open">
                  <ArrowRight size={20} />
                </span>
              </button>
              <div className="card-copy">
                <span className="card-platform">
                  <Service name={show.platform} />
                </span>
                <button className="title-button" onClick={() => setSelected(show.id)}>
                  <h3>{show.name}</h3>
                </button>
                <p className={next?.number === 1 ? 'coming-date' : ''}>
                  {show.mediaType === 'movie' ? (
                    show.premiereDate ? (
                      <>
                        <CalendarDays size={13} />
                        {dateLabel(show.premiereDate)} · {movieLabel(show)}
                      </>
                    ) : (
                      'OTT date unknown'
                    )
                  ) : next ? (
                    <>
                      <CalendarDays size={13} />
                      {dateLabel(next.date, {
                        month: 'short',
                        day: 'numeric',
                        ...(next.date.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}),
                      })}
                      <span>· {next.number === 1 ? `Season ${next.season}` : episodeCode(next)}</span>
                    </>
                  ) : (
                    <>Next release date unannounced</>
                  )}
                </p>
              </div>
              <button
                className="card-remove"
                onClick={() => mutate(show.id, true)}
                disabled={busy !== null}
                aria-label={`Remove ${show.name}`}
                title={`Remove ${show.name}`}
              >
                <Trash2 size={16} />
              </button>
            </article>
          );
        })}
        <button className="add-card" onClick={openSearch}>
          <span>
            <Plus size={26} />
          </span>
          <strong>Make room for another.</strong>
          <p>Find your next favorite show or film</p>
          <span className="text-link">
            Add show or movie <ArrowRight size={15} />
          </span>
        </button>
      </div>
      {filteredShows.length === 0 && shows.length > 0 && (
        <p className="empty-note">No titles match your search and filters.</p>
      )}
    </section>
  );
  const title = tabs.find((item) => item[0] === tab)?.[1] || 'Home';
  const navigation = tabs.map(([id, label, Icon], i) => (
    <button
      key={id}
      aria-label={label}
      title={label + '  ⌘' + (i + 1)}
      aria-current={tab === id ? 'page' : undefined}
      className={'nav-item ' + (tab === id ? 'active' : '')}
      onClick={() => navigate(id)}
    >
      <Icon size={19} />
      <span>{label}</span>
      {id === 'activity' && !!data?.unreadActivity && <b>{data.unreadActivity}</b>}
    </button>
  ));
  return (
    <div className={'app-shell ' + (guide.collapsed ? 'folded' : '')}>
      <a href="#content" className="skip">
        Skip to content
      </a>
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate('overview')} aria-label="Next Up home">
          <CirclePlay className="accent" size={30} />
          <span>Next Up</span>
        </button>
        <nav aria-label="Main navigation">{navigation}</nav>
        <button
          className="nav-item fold"
          aria-label={guide.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => update({ collapsed: !guide.collapsed })}
        >
          <PanelLeft size={19} />
          <span>Collapse</span>
        </button>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <div className="topbar-right">
            <button className="omni" onClick={openSearch}>
              <Search size={17} />
              <span>Search or add</span>
              <kbd>⌘ K</kbd>
            </button>
            <button
              className="icon-button"
              disabled={refreshing}
              title="Refresh releases"
              aria-label="Refresh releases"
              onClick={() => load(true)}
            >
              <RefreshCw className={refreshing ? 'spin' : ''} size={18} />
            </button>
          </div>
        </header>
        <nav className="mobile-nav" aria-label="Compact navigation">
          {navigation}
        </nav>
        <main id="content" tabIndex={-1}>
          {!['settings', 'history', 'activity'].includes(tab) && !!guide.services.length && (
            <div className="service-filter">
              <MyServices guide={guide} update={update} />
            </div>
          )}
          {['calendar', 'shows'].includes(tab) && (
            <FilterBar
              value={filters}
              onChange={setFilters}
              platforms={Array.from(new Set(shows.flatMap(servicesFor))).sort()}
            />
          )}
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button onClick={() => load()}>Try again</button>
            </div>
          )}
          {data && data.refreshFailures > 0 && (
            <div className="notice" role="status">
              Some release dates couldn’t be refreshed. Your last saved dates are shown.{' '}
              <button onClick={() => load(true)}>Retry</button>
            </div>
          )}
          {loading ? (
            <div className="loading-state">
              <LoaderCircle size={28} className="spin" />
              <h2>Getting your lineup ready</h2>
              <p>A good show is worth the wait.</p>
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <Home
                  guide={guide}
                  shows={visible}
                  saved={watchLater}
                  today={today}
                  open={setSelected}
                  go={navigate}
                  events={data?.activity || []}
                  search={openSearch}
                  add={(id, name) => mutate(id, false, name)}
                  save={saveWatch}
                  Poster={Poster}
                  menu={setContext}
                />
              )}
              {tab === 'history' && (
                <HistoryPage history={Object.values(data?.history || {})} shows={shows} open={setSelected} />
              )}
              {tab === 'watch' && (
                <>
                  <div className="lineup">
                    <StatePicker value={state} onChange={setState} />
                  </div>
                  <WatchNext
                    shows={visible.filter(matchesState).filter((s) => !!state || !paused(s))}
                    saved={watchLater
                      .filter(matches)
                      .filter(matchesState)
                      .filter((s) => !!state || !paused(s))}
                    today={today}
                    busy={busy !== null}
                    onOpen={setSelected}
                    onSearch={openSearch}
                    onSave={saveWatch}
                    Poster={Poster}
                  />
                </>
              )}
              {tab === 'shows' && library}
              {tab === 'recommendations' && (
                <Recommendations
                  guide={guide}
                  shows={shows}
                  focusId={recommendationFocus}
                  onFocus={setRecommendationFocus}
                  onAdd={(id, name) => mutate(id, false, name)}
                  onSaveLater={(id, name) => saveWatch({ id, action: 'save-later' }, name)}
                  saved={watchLater}
                  addingId={busy}
                  Poster={Poster}
                />
              )}

              {tab === 'activity' && (
                <ActivityPanel
                  events={data?.activity || []}
                  onShow={(id) => {
                    if (shows.some((s) => s.id === id)) setSelected(id);
                    else if (data?.activity?.some((e) => e.showId === id && e.kind === 'people')) {
                      openSearch();
                      setQuery(data.activity.find((e) => e.showId === id)!.showName);
                    } else setToast({ message: 'This title is no longer in your list.' });
                  }}
                />
              )}
              {tab === 'settings' && prefs && (
                <>
                  <GuideSettings guide={guide} shows={shows} update={update} />
                  <SettingsPanel
                    prefs={prefs}
                    backups={data?.backups || []}
                    save={savePreferences}
                    reload={load}
                    onMessage={(message) => setToast({ message })}
                  />
                </>
              )}

              {tab === 'calendar' && (
                <ReleaseCalendar
                  shows={calendarShows}
                  today={today}
                  month={month}
                  range={filters.range}
                  onMonth={setMonth}
                  onOpen={setSelected}
                  Poster={Poster}
                />
              )}
            </>
          )}
          <footer>
            <span>
              <span className={`tiny-dot ${data?.refreshFailures ? 'warning-dot' : ''}`} />
              {refreshing
                ? 'Checking for new dates…'
                : data?.refreshFailures
                  ? 'Showing saved dates'
                  : 'Automatically checks for new dates when you visit'}
            </span>
            <div>
              <a href="https://www.tvmaze.com" target="_blank" rel="noreferrer">
                Data & artwork: TVmaze
              </a>
              <span>·</span>
              <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
                CC BY-SA
              </a>
              <span>·</span>
              <span>U.S. &amp; India release dates</span>
            </div>
          </footer>
        </main>
      </div>
      {searchOpen && (
        <Modal onClose={() => setSearchOpen(false)} label="Search and add" className="search-dialog">
          <div className="dialog-heading">
            <h2>Search and add</h2>
            <button className="icon-button" aria-label="Close search" onClick={() => setSearchOpen(false)}>
              <X size={20} />
            </button>
          </div>
          <label className="search-field">
            <Search size={19} />
            <input
              autoFocus
              aria-label="Search library, shows and movies"
              placeholder="Title, person or service"
              value={query}
              maxLength={100}
              onChange={(e) => setQuery(e.target.value)}
            />
            {searching && <LoaderCircle size={18} className="spin" />}
          </label>
          <div className="lineup search-scopes">
            {['all', 'tv', 'movie'].map((key, i) => (
              <button key={key} className="chip" aria-pressed={scope === key} onClick={() => setScope(key)}>
                {['All', 'TV shows', 'Movies · India OTT'][i]}
              </button>
            ))}
          </div>
          <div className="search-results" aria-live="polite">
            {localResults.map((s) => (
              <button
                key={s.id}
                className="search-result"
                onClick={() => {
                  setSearchOpen(false);
                  setSelected(s.id);
                }}
              >
                <Poster show={s} />
                <strong>{s.name}</strong>
                <span>
                  {shows.some((show) => show.id === s.id) ? 'In library' : 'Saved'} · {s.platform}
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {(searchError || searchNotice) && <p>{searchError || searchNotice}</p>}
            {query.trim().length < 2 ? (
              <p className="empty-note">Type at least two characters to search TVmaze and Indian movie listings.</p>
            ) : !results.length && !localResults.length && !searching ? (
              <p className="empty-note">No matches. Try a different spelling.</p>
            ) : null}
            {results
              .filter((r) => !localResults.some((s) => s.id === r.id))
              .map((result) => {
                const added = shows.some((s) => s.id === result.id),
                  saved = watchLater.some((s) => s.id === result.id);
                return (
                  <div className="search-result" key={result.id}>
                    <Poster show={result} />
                    <div>
                      <h3>{result.name}</h3>
                      <p>
                        {result.mediaType === 'movie' ? 'Movie' : 'Series'} · {result.year} · {result.platform}
                      </p>
                      {result.mediaType === 'movie' && (
                        <small>
                          {result.premiereDate
                            ? movieLabel(result) + ' · ' + result.premiereDate
                            : result.streaming?.length
                              ? 'Streaming now'
                              : 'OTT date unknown'}
                        </small>
                      )}
                    </div>
                    <button
                      className="small-button"
                      aria-label={(added ? 'Added' : 'Add') + ' ' + result.name}
                      disabled={added || busy !== null}
                      onClick={() => mutate(result.id)}
                    >
                      {added ? 'Added' : '+ Add'}
                    </button>
                    <button
                      className="small-button"
                      aria-label={(saved ? 'Saved' : 'Save for later') + ' · ' + result.name}
                      disabled={saved || busy !== null}
                      onClick={() => saveWatch({ id: result.id, action: 'save-later' }, result.name)}
                    >
                      {saved ? 'Saved' : 'Save for later'}
                    </button>
                  </div>
                );
              })}
          </div>
        </Modal>
      )}
      {actionShow && (
        <Modal label="Title actions" className="context-dialog" onClose={() => setContext(null)}>
          <div className="stack">
            <div className="lineup">
              <h2>{actionShow.name}</h2>
              <button className="icon-button" aria-label="Close actions" onClick={() => setContext(null)}>
                <X />
              </button>
            </div>
            <button
              className="small-button"
              onClick={() => {
                setSelected(actionShow.id);
                setContext(null);
              }}
            >
              Open details
            </button>
            <WatchLink show={actionShow} />
            <button
              className="small-button"
              onClick={() => {
                setContext(null);
                saveWatch(
                  actionShow.mediaType === 'movie'
                    ? { id: actionShow.id, action: 'movie', watched: !actionShow.watch?.watched.includes('movie') }
                    : { id: actionShow.id, action: 'caught-up' },
                  actionShow.name,
                );
              }}
            >
              {actionShow.mediaType === 'movie'
                ? actionShow.watch?.watched.includes('movie')
                  ? 'Mark unwatched'
                  : 'Mark watched'
                : 'Mark all released episodes watched'}
            </button>
            <button
              className="small-button"
              onClick={() => {
                setContext(null);
                saveWatch({ id: actionShow.id, action: 'save-later' }, actionShow.name);
              }}
            >
              Save for later
            </button>
            <button
              className="small-button"
              onClick={() => {
                setContext(null);
                setRecommendationFocus(actionShow.id);
                setTab('recommendations');
              }}
            >
              More like this
            </button>
            <button
              className="remove-button"
              onClick={() => {
                setContext(null);
                mutate(actionShow.id, true);
              }}
            >
              Remove from library
            </button>
          </div>
        </Modal>
      )}
      {detail && (
        <Modal
          onClose={() => setSelected(null)}
          label={`${detail.name} release schedule`}
          className="detail-dialog"
        >
          <div
            className="detail-cover"
            style={{ backgroundImage: `url("${detail.backdrop || detail.poster || ''}")` }}
          >
            <div />
            <button className="cover-close" onClick={() => setSelected(null)} aria-label="Close title details">
              <X size={22} />
            </button>
            <span className={`badge ${showState(detail, today).kind}`}>{showState(detail, today).label}</span>
          </div>
          <div className="detail-content">
            <span className="eyebrow accent">
              {detail.mediaType === 'movie' && 'MOVIE · '}
              {detail.platform} <span>·</span> {detail.genres.join(' / ')}
            </span>
            <h2>{detail.name}</h2>
            <p className="summary">{detail.summary}</p>
            {detailFollowed && (
              <button
                className="small-button detail-recommendations"
                onClick={() => {
                  setRecommendationFocus(detail.id);
                  setSelected(null);
                  setTab('recommendations');
                }}
              >
                <Sparkles size={15} />
                More like this
              </button>
            )}
            <Personal s={detail} guide={guide} update={update} today={today} />
            {error && <p role="alert">{error}</p>}
            {detail.mediaType === 'movie' ? (
              <MovieDetails
                movie={detail}
                today={showToday(detail, today)}
                busy={busy !== null}
                onSave={saveWatch}
              />
            ) : (
              <>
                <WatchProgress
                  key={detail.id}
                  show={detail}
                  today={showToday(detail, today)}
                  busy={busy !== null}
                  onSave={saveWatch}
                />
                {nextEpisode(detail, today) ? (
                  <div className="next-release-box">
                    <CalendarDays size={24} />
                    <div>
                      <span>{nextEpisode(detail, today)!.number === 1 ? 'COMING SOON' : 'NEXT RELEASE'}</span>
                      <h3>
                        {dateLabel(nextEpisode(detail, today)!.date, {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </h3>
                      <p>
                        {episodeCode(nextEpisode(detail, today)!)} ·{' '}
                        {daysAway(nextEpisode(detail, today)!.date, showToday(detail, today)) === 0
                          ? 'Today'
                          : `${daysAway(nextEpisode(detail, today)!.date, showToday(detail, today))} days to go`}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="next-release-box">
                    <Clock3 size={24} />
                    <div>
                      <h3>{detail.status === 'Ended' ? 'The series has ended' : 'Next season date unannounced'}</h3>
                      <p>
                        {detail.status === 'Ended'
                          ? 'We’ll keep this show in your list.'
                          : 'We’ll keep checking for an announced return.'}
                      </p>
                    </div>
                  </div>
                )}
                <div className="detail-section-heading">
                  <h3>Upcoming releases</h3>
                  <span>{detail.region === 'IN' ? 'India' : 'U.S. / global'}</span>
                </div>
                {detail.episodes.filter((e) => e.date >= showToday(detail, today)).length ? (
                  detail.episodes
                    .filter((e) => e.date >= showToday(detail, today))
                    .map((e) => (
                      <div className="episode-row" key={e.id}>
                        <span className={e.number === 1 ? 'accent' : ''}>
                          {e.number === 1 ? premiereLabel(e) : episodeCode(e)}
                        </span>
                        <strong>{e.name === 'TBA' ? 'Title to be announced' : e.name}</strong>
                        <time dateTime={e.date}>
                          {dateLabel(e.date, {
                            month: 'short',
                            day: 'numeric',
                            ...(e.date.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}),
                          })}
                        </time>
                      </div>
                    ))
                ) : (
                  <p className="empty-note">No upcoming dates have been announced.</p>
                )}
              </>
            )}
            <p className="checked-at">
              Last checked{' '}
              {new Date(detail.checkedAt).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                timeZone: detail.region === 'IN' ? 'Asia/Kolkata' : 'America/New_York',
              })}
              . Dates may change.
            </p>
            {prefs && detailFollowed && (
              <ShowOptions
                key={detail.id}
                show={detail}
                prefs={prefs}
                save={savePreferences}
                onMessage={(message) => setToast({ message })}
              />
            )}
            <div className="detail-actions">
              {hasDesktop() && detailFollowed && (
                <button
                  className="small-button"
                  onClick={() =>
                    desktop('subscribeCalendar', { show: detail.id }).catch((e) => setError(e.message))
                  }
                >
                  <CalendarDays size={14} />
                  Subscribe to this {detail.mediaType === 'movie' ? 'movie' : 'show'}
                </button>
              )}
              {detailFollowed && (
                <button
                  className="small-button"
                  onClick={() =>
                    saveDownload(`/api/calendar?show=${detail.id}`, `next-up-${detail.id}.ics`).catch((e) =>
                      setError(e.message),
                    )
                  }
                >
                  <Download size={14} />
                  Export calendar
                </button>
              )}
              <a className="small-button" href={detail.sourceUrl} target="_blank" rel="noreferrer">
                View schedule source <ExternalLink size={14} />
              </a>
              {detail.officialUrl && (
                <a className="text-link" href={detail.officialUrl} target="_blank" rel="noreferrer">
                  Official site <ExternalLink size={13} />
                </a>
              )}
              {detailFollowed && (
                <button className="remove-button" onClick={() => mutate(detail.id, true)} disabled={busy !== null}>
                  <Trash2 size={15} />
                  Remove {detail.mediaType === 'movie' ? 'movie' : 'show'}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              onClick={() => {
                const undo = toast.undo;
                setToast(null);
                undo?.();
              }}
              disabled={busy !== null}
            >
              Undo
            </button>
          )}
          <button className="icon-button" onClick={() => setToast(null)} aria-label="Dismiss notification">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
