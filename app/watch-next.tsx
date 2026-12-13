'use client';

import { useState, type ComponentType, type ReactNode } from 'react';
import { Bookmark, Check, ChevronRight, ListChecks, Play, Plus, Tv, X } from 'lucide-react';
import { subscribed } from '../local/guide.mjs';
import { movieLabel } from '../local/media.mjs';
import { dateLabel, showToday, servicesFor } from './lib/dates';
import { progressFor, seasonsFor, watchEpisodes, watchKey } from '../local/watch-progress.mjs';
import type { Episode, Show, WatchAction } from './lib/types';

type SaveWatch = (action: WatchAction, name: string) => Promise<boolean>;
type PosterComponent = ComponentType<{ show: { name: string; poster: string | null } }>;

const episodeTitle = (episode: Episode) =>
  episode.name && !/^tba$/i.test(episode.name) ? episode.name : `Episode ${episode.number}`;
const episodeCount = (count: number) => `${count} episode${count === 1 ? '' : 's'}`;
const seasonCount = (count: number) => `${count} season${count === 1 ? '' : 's'}`;

interface WatchNextProps {
  shows: Show[];
  saved: Show[];
  today: string;
  busy: boolean;
  onOpen: (id: number) => void;
  onSearch: () => void;
  onSave: SaveWatch;
  Poster: PosterComponent;
}

export function WatchNext({ shows, saved, today, busy, onOpen, onSearch, onSave, Poster }: WatchNextProps) {
  const [service, setService] = useState('');
  const services = [...new Set([...shows, ...saved].flatMap(servicesFor))].sort();
  const activeService = services.includes(service) ? service : '';
  const matchesService = (show: Show) => !activeService || servicesFor(show).includes(activeService);
  const movies = shows.filter(show => show.mediaType === 'movie' && show.watch?.mode !== 'later' && matchesService(show));
  const unwatched = movies.filter(movie => !movie.watch?.watched.includes('movie'));
  const seen = movies.filter(movie => movie.watch?.watched.includes('movie'));
  const ready = unwatched.filter(movie => subscribed(movie,showToday(movie,today)) || movie.choice?.notify!=='subscription'&&movie.premiereDate && movie.premiereDate <= showToday(movie, today));
  const waiting = unwatched.filter(movie => !ready.includes(movie))
    .sort((a, b) => (a.premiereDate ?? '9999').localeCompare(b.premiereDate ?? '9999'));
  const series = shows.filter(show => show.mediaType !== 'movie');
  const tracking = series.filter(show => (show.watch?.mode === 'watching'||show.choice?.status==='watching') && matchesService(show))
    .map(show => {
      const seasons = seasonsFor(show.episodes, show.watch?.watched, showToday(show, today));
      return { show, seasons, remaining: seasons.filter(season => season.watchedCount < season.releasedCount) };
    });
  const continueWatching = tracking.filter(item => item.remaining.length);
  const caughtUp = tracking.filter(item => !item.remaining.length);
  const setup = series.filter(show => !show.watch && show.choice?.status!=='watching' && matchesService(show));
  const queue = saved.filter(matchesService);
  const total = continueWatching.reduce((count, item) => count + item.remaining.length, 0);
  const completed = tracking.reduce((count, item) => count + item.seasons.filter(season => season.checked && !season.airing).length, 0);

  function section(title: string, count: number, children: ReactNode, empty: string) {
    return <section className="watch-section">
      <h2>{title} <span className="count">{count}</span></h2>
      {count ? <div className="watch-rows">{children}</div> : <p className="watch-section-empty">{empty}</p>}
    </section>;
  }

  function row(show: Show, label: ReactNode, description: string, actions?: ReactNode) {
    return <article className="watch-row" key={show.id} aria-label={show.name}>
      <div className="watch-poster"><Poster show={show} /></div>
      <div className="watch-row-text">
        <p className="watch-platform">{show.platform}</p>
        <h3><button className="title-button" onClick={() => onOpen(show.id)}>{show.name}</button></h3>
        <p className="watch-row-label">{label}</p>
        {description && <p className="watch-row-meta">{description}</p>}
      </div>
      <div className="watch-row-actions">
        {actions}
        <button className="icon-button" aria-label={`Open ${show.name} details`} onClick={() => onOpen(show.id)}>
          <ChevronRight size={17} />
        </button>
      </div>
    </article>;
  }

  function movieRow(movie: Show) {
    const watched = movie.watch?.watched.includes('movie');
    const label = subscribed(movie,showToday(movie,today))?'Streaming now · '+(movie.streaming?.join(', ')||movie.platform):movie.choice?.notify==='subscription'&&!movie.dates?.subscription?'Waiting for subscription':movie.premiereDate ? movieLabel(movie) + ' · ' + dateLabel(movie.premiereDate, {month:'short',day:'numeric',year:'numeric'}) : 'OTT date unknown';
    return row(movie, label, 'India' + (movie.language ? ' · ' + movie.language : ''),
      <button className="small-button watch-mark" disabled={busy}
        onClick={() => onSave({id: movie.id, action:'movie', watched: !watched}, movie.name)}>
        <Check size={15}/>{watched ? 'Mark unwatched' : 'Mark watched'}
      </button>);
  }

  if (!shows.length && !saved.length) return <div className="feature-empty">
    <Tv size={30} /><h2>Add a show or movie</h2><p>Start with something you’re watching or save a show for later.</p>
    <button className="primary-button" onClick={onSearch}><Plus size={16} />Add a title</button>
  </div>;

  return <div className="watch-page">
    <div className="watch-toolbar">
      <p><Play size={15} /><strong>{[series.length ? seasonCount(total) : '', movies.length ? ready.length + (ready.length === 1 ? ' movie' : ' movies') : ''].filter(Boolean).join(' · ') || 'Saved for Later'}{(series.length > 0 || movies.length > 0) && ' left to watch'}</strong>{series.length > 0 && <span>{seasonCount(completed)} watched</span>}</p>
      <label><span>Service</span><select aria-label="Filter Watch Next by service" value={activeService} onChange={event => setService(event.target.value)}>
        <option value="">All services</option>
        {services.map(platform => <option key={platform}>{platform}</option>)}
      </select></label>
    </div>

    {ready.length > 0 && section('Movies to watch', ready.length, ready.map(movieRow), '')}
    {waiting.length > 0 && section('Waiting for OTT', waiting.length, waiting.map(movieRow), '')}
    {series.length > 0 && section('Continue watching', continueWatching.length, continueWatching.map(({ show, remaining }) => {
      const next = remaining[0];
      const available = next.releasedCount - next.watchedCount;
      const backlog = remaining.length > 1 ? ` · ${seasonCount(remaining.length)} left` : '';
      return row(show, <><strong>Season {next.number}</strong>{next.airing && ' · Airing'}</>,
        `${episodeCount(available)} left in this season${backlog}`,
        <button className="small-button watch-mark" disabled={busy}
          aria-label={next.airing ? `Catch up on ${show.name} season ${next.number}` : `Mark ${show.name} season ${next.number} done`}
          onClick={() => onSave({ id: show.id, action: 'season', season: next.number, watched: true }, show.name)}>
          <Check size={15} />{next.airing ? 'Catch up' : `Season ${next.number} done`}
        </button>);
    }), setup.length ? 'Open a show below and check off the seasons you’ve seen.' : 'Your next unwatched season will appear here.')}

    {setup.length > 0 && <details className="watch-setup" open={continueWatching.length ? undefined : true}>
      <summary><ListChecks size={17} /><strong>Set up progress</strong><span className="count">{setup.length}</span></summary>
      <div className="watch-rows">{setup.map(show => row(show, 'Check off the seasons you’ve seen', '',
        <button className="small-button" onClick={() => onOpen(show.id)}>Seasons</button>))}</div>
    </details>}

    {section('Saved for Later', queue.length, queue.map(show => {
      if (show.mediaType === 'movie') {
        return row(show, show.premiereDate ? movieLabel(show) + ' · ' + dateLabel(show.premiereDate) : 'OTT date unknown', 'Movie · India',
          <><button className="small-button" disabled={busy} onClick={() => onSave({id: show.id, action:'start'}, show.name)}>
            <Plus size={14}/>Track movie</button>
            <button className="icon-button" aria-label={`Remove ${show.name} from Saved for Later`} disabled={busy}
              onClick={() => onSave({ id: show.id, action: 'remove-later' }, show.name)}><X size={16}/></button></>);
      }
      const available = seasonsFor(show.episodes, show.watch?.watched, showToday(show, today)).filter(season => season.releasedCount > season.watchedCount).length;
      return row(show, available ? `${seasonCount(available)} ready to watch` : 'Waiting for a release', '',
        <><button className="small-button" disabled={busy} onClick={() => onOpen(show.id)}><Play size={14} />Start watching</button>
          <button className="icon-button" aria-label={`Remove ${show.name} from Saved for Later`} disabled={busy}
            onClick={() => onSave({ id: show.id, action: 'remove-later' }, show.name)}><X size={16} /></button></>);
    }), 'Save a title from search or For You to try it later.')}

    {seen.length > 0 && section('Watched movies', seen.length, seen.map(movieRow), '')}
    {series.length > 0 && section('Caught up', caughtUp.length, caughtUp.map(({ show, seasons }) => {
      const next = show.episodes.find(episode => episode.date > showToday(show, today));
      const releases = next ? `Next release ${dateLabel(next.date, { month: 'short', day: 'numeric', year: 'numeric' })}`
        : show.status === 'Ended' ? 'Series complete' : 'Next release date unannounced';
      const completed = seasons.filter(season => season.checked && !season.airing).length;
      return row(show, seasons.some(season => season.releasedCount) || next ? releases : 'Waiting for a release',
        completed ? `${seasonCount(completed)} watched` : '');
    }), 'Shows move here once you’ve watched what’s released.')}
  </div>;
}

interface WatchProgressProps {
  show: Show;
  today: string;
  busy: boolean;
  onSave: SaveWatch;
}

export function WatchProgress({ show, today, busy, onSave }: WatchProgressProps) {
  const progress = progressFor(show.episodes, show.watch?.watched, today);
  const episodes = watchEpisodes(show.episodes);
  const seasons = seasonsFor(show.episodes, show.watch?.watched, today);
  const [season, setSeason] = useState(() => progress.next?.season ?? progress.released.at(-1)?.season ?? episodes[0]?.season);
  const [checkpoint, setCheckpoint] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [message, setMessage] = useState('');
  const starting = show.watch?.mode !== 'watching';
  const currentSeason = seasons.some(item => item.number === season) ? season : seasons[0]?.number;
  const seasonEpisodes = episodes.filter(episode => episode.season === currentSeason);
  const releasedInSeason = seasonEpisodes.filter(episode => episode.date <= today);
  const checked = new Set(show.watch?.watched);
  const checkpointValid = releasedInSeason.some(episode => watchKey(episode) === checkpoint);

  async function update(action: WatchAction, success = 'Progress saved.') {
    setMessage('Saving…');
    const ok = await onSave(action, show.name);
    setMessage(ok ? success : 'Couldn’t save your progress. Try again.');
  }

  return <section className="watch-progress" aria-label={`Watch progress for ${show.name}`}>
    <div className="detail-section-heading"><h3>Seasons watched</h3><ListChecks size={17} /></div>
    {seasons.length ? <ul className="watch-season-list">
      {seasons.map(item => {
        const status = item.airing ? 'Airing' : item.upcoming ? `Premieres ${dateLabel(item.upcoming)}` : '';
        const label = item.airing ? `Caught up on Season ${item.number}` : `Season ${item.number} done`;
        const description = item.checked ? (item.airing ? 'Caught up' : 'Watched')
          : item.releasedCount ? `${item.watchedCount} of ${item.releasedCount} released watched` : '';
        return <li className={`watch-season-row ${item.checked ? 'is-watched' : ''}`} key={item.number}>
          <label>
            <input type="checkbox" checked={item.checked} disabled={busy || !item.releasedCount} aria-label={label}
              onChange={event => {
                const watched = event.target.checked;
                const result = watched
                  ? (item.airing ? `Caught up on Season ${item.number}.` : `Season ${item.number} marked done.`)
                  : `Season ${item.number} marked unwatched.`;
                void update({id:show.id, action:'season', season:item.number, watched}, result);
              }} />
            <strong>Season {item.number}</strong>
            {status && <span className="watch-season-status">{status}</span>}
            {description && <small>{description}</small>}
          </label>
        </li>;
      })}
    </ul> : <p className="settings-help">Season information will appear when release dates are available.</p>}

    <div className="watch-choice">
      {starting && <button className="small-button" disabled={busy} onClick={() => update({ id: show.id, action: 'start' })}>
        <Play size={14} />{checked.size ? 'Resume watching' : 'Track from the beginning'}
      </button>}
      {show.watch?.mode !== 'later' && <button className="text-link" disabled={busy}
        onClick={() => update({ id: show.id, action: 'save-later' }, 'Saved for later. Your progress is kept.')}>
        <Bookmark size={13} />Save for Later
      </button>}
      {episodes.length > 0 && <button className="text-link" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide episode details' : 'Episode details'}</button>}
    </div>

    {expanded && currentSeason !== undefined && <div className="watch-season">
      <div className="watch-season-controls">
        <label>Season <select aria-label="Choose a season" value={currentSeason} onChange={event => {
          setSeason(Number(event.target.value));
          setCheckpoint('');
        }}>
          {seasons.map(item => <option key={item.number} value={item.number}>{item.number}</option>)}
        </select></label>
        {progress.remaining.length > 0 && <button className="small-button" disabled={busy}
          onClick={() => update({ id: show.id, action: 'caught-up' })}>I’m caught up on every season</button>}
      </div>
      {releasedInSeason.length > 0 && <div className="watch-checkpoint">
        <label><span>Mark all earlier episodes watched through</span>
          <select aria-label="Watched through episode" value={checkpointValid ? checkpoint : ''} onChange={event => setCheckpoint(event.target.value)}>
            <option value="">Select episode</option>
            {releasedInSeason.map(episode => <option key={watchKey(episode)} value={watchKey(episode)}>E{episode.number} · {episodeTitle(episode)}</option>)}
          </select></label>
        <button className="small-button" disabled={busy || !checkpointValid}
          onClick={() => update({ id: show.id, action: 'through', episode: checkpoint })}>Mark watched through</button>
      </div>}
      <ul className="watch-episode-list">
        {seasonEpisodes.map(episode => {
          const key = watchKey(episode);
          const released = episode.date <= today;
          const watched = checked.has(key);
          return <li key={key} className={`watch-episode ${watched ? 'is-watched' : ''}`}>
            <label>
              <input type="checkbox" aria-label={`Watched episode ${episode.number}`} checked={watched} disabled={!released || busy}
                onChange={() => update({ id: show.id, action: 'episode', episode: key, watched: !watched }, watched ? 'Episode marked unwatched.' : 'Episode marked watched.')} />
              <span className="watch-episode-number">E{episode.number}</span>
              <span>{episodeTitle(episode)}</span>
            </label>
            <time dateTime={episode.date}>{released ? '' : 'Releases '}{dateLabel(episode.date)}</time>
          </li>;
        })}
      </ul>
    </div>}
    {message && <p className="watch-feedback" role="status">{message}</p>}
  </section>;
}
