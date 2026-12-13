import { useState, useEffect, useRef, type ReactNode, type ComponentType } from 'react';
import {
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Check,
  Plus,
  Heart,
  ThumbsUp,
  ThumbsDown,
  Clapperboard,
} from 'lucide-react';
import { desktop, hasDesktop } from './desktop-features';
import type {
  Show,
  Guide,
  Choice,
  WatchAction,
  Recommendation,
  RecommendationResponse,
  HistoryItem,
  ActivityEvent,
} from './lib/types';
import { dateLabel, daysAway, episodeCode, relativeDate, showToday, showState, nextEpisode } from './lib/dates';
import { paused, finishedSeasons, onServices, serviceKey, subscribed, followedPerson } from '../local/guide.mjs';
import { progressFor } from '../local/watch-progress.mjs';
import { releaseEntries } from '../local/media.mjs';

const logos: Record<string, string> = {
  netflix: 'pbpMk2JmcoNnQwx5JGpXngfoWtp',
  primevideo: 'pvske1MyAoymrs5bguRfVqYiM9a',
  jiohotstar: 'kVqjgpcwvDJOhCupjcLzwwtOp52',
  'disney+': '97yvRBw1GzX7fXprcF80er19ot',
  hulu: 'bxBlRPEPpMVDc4jMhSrTf2339DW',
  peacock: '2aGrp1xw3qhwCYvNGAJZPdjfeeX',
  hbomax: 'jbe4gVSfRlbPTdESXhEKpornsfu',
  sonyliv: '3973zlBbBXdXxaWqRWzGG2GYxbT',
  appletv: 'mcbz1LgtErU9p4UdbZ0rG6RTWHX',
  'paramount+': 'fts6X10Jn4QT0X6ac3udKEn2tJA',
  'amc+': 'ovmu6uot1XVvsemM2dDySXLiX57',
  crunchyroll: 'fzN5Jok5Ig1eJ7gyNGoMhnLSCfh',
};
const services = [
  'Netflix',
  'Prime Video',
  'JioHotstar',
  'Apple TV',
  'HBO Max',
  'Hulu',
  'Disney+',
  'SonyLIV',
  'ZEE5',
  'Paramount+',
  'Peacock',
  'AMC+',
  'Crunchyroll',
  'aha',
  'Sun NXT',
  'Amazon MX Player',
  'Hoichoi',
];
export function Service({ name }: { name: string }) {
  const logo = logos[serviceKey(name.split(',')[0])];
  return (
    <span className="service">
      {logo && (
        <img
          alt=""
          src={'https://image.tmdb.org/t/p/w45/' + logo + '.jpg'}
          loading="lazy"
          onError={(e) => (e.currentTarget.hidden = true)}
        />
      )}
      {name}
    </span>
  );
}
function watchURL(s: Show) {
  const base: Record<string, string> = {
    netflix: 'https://www.netflix.com/search?q=',
    primevideo: 'https://www.primevideo.com/search?phrase=',
    jiohotstar: 'https://www.hotstar.com/in/explore?search_query=',
    appletv: 'https://tv.apple.com/search?term=',
    hulu: 'https://www.hulu.com/search?q=',
    sonyliv: 'https://www.sonyliv.com/search?q=',
  };
  const search = base[serviceKey(s.platform.split(',')[0])];
  return (
    s.choice?.link ||
    s.officialUrl ||
    (search ? search + encodeURIComponent(s.name) : s.offerUrl) ||
    'https://www.justwatch.com/' + (s.region === 'IN' ? 'in' : 'us') + '/search?q=' + encodeURIComponent(s.name)
  );
}
export function WatchLink({ show }: { show: Show }) {
  return (
    <a className="small-button" target="_blank" rel="noreferrer" href={watchURL(show)}>
      {show.choice?.link || show.officialUrl ? 'Open ' + show.platform : 'Find where to watch'}
      <ArrowUpRight size={16} />
    </a>
  );
}
type Shared = { guide: Guide; update: (value: Partial<Guide>) => void };
const toggle = (list: string[], item: string) =>
  list.includes(item) ? list.filter((v) => v !== item) : [...list, item];
export function appearance(guide: Guide) {
  const root = document.documentElement;
  root.dataset.theme = guide.theme;
  root.dataset.density = guide.density;
  root.dataset.contrast = String(guide.contrast);
  root.dataset.motion = String(guide.motion);
  root.style.fontSize = guide.scale + '%';
}
export function personalStatus(s: Show, today: string) {
  const day = showToday(s, today);
  const status = s.choice?.status;
  if (status && status !== 'auto') return status;
  if (s.watch?.mode === 'later') return 'want';
  if (s.mediaType === 'movie')
    return s.watch?.watched.includes('movie')
      ? 'watched'
      : (s.premiereDate && s.premiereDate <= day) || subscribed(s, day)
        ? 'want'
        : 'waiting';
  const p = progressFor(s.episodes, s.watch?.watched, day);
  if (p.released.length && !p.remaining.length) return 'watched';
  return !p.released.length ? 'waiting' : s.watch?.mode === 'watching' ? 'watching' : 'want';
}
const states: Record<string, string> = {
  want: 'Want to watch',
  watching: 'Watching',
  watched: 'Watched / caught up',
  waiting: 'Waiting',
  hold: 'On hold',
  dropped: 'Dropped',
};
export function StatePicker({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <select
      className="feature-select"
      aria-label="Watch status"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">All watch states</option>
      {Object.entries(states).map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  );
}
export function Personal({ s, today, guide, update }: { s: Show; today: string } & Shared) {
  const choice = s.choice || {};
  const save = (part: Choice) => update({ titles: { ...guide.titles, [s.id]: { ...choice, ...part } } });
  const film = s.mediaType === 'movie';
  const [link, setLink] = useState(choice.link || '');
  const people = [...new Set([...(s.directors || []), ...(s.creators || []), ...(s.cast || [])])];
  const stages = {
    theater: 'In theaters',
    rental: 'Paid rental',
    subscription: 'Subscription',
    leaving: 'Leaving service',
  };
  const full = finishedSeasons(s, showToday(s, today));
  return (
    <section className="personal stack">
      <div className="lineup">
        <select
          aria-label="Personal status"
          className="feature-select"
          value={choice.status || 'auto'}
          onChange={(e) => save({ status: e.target.value })}
        >
          <option value="auto">Auto · {states[personalStatus({ ...s, choice: {} }, today)]}</option>
          {Object.entries(states)
            .filter(([key]) => key !== 'watched')
            .map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
        </select>
        <WatchLink show={s} />
      </div>
      <div role="group" aria-label="My rating" className="lineup">
        {(['loved', 'liked', 'disliked'] as const).map((r, i) => {
          const Icon = [Heart, ThumbsUp, ThumbsDown][i];
          return (
            <button
              key={r}
              className="chip"
              aria-pressed={choice.rating === r}
              onClick={() => save({ rating: choice.rating === r ? '' : r })}
            >
              <Icon size={15} />
              {['Loved', 'Liked', 'Disliked'][i]}
            </button>
          );
        })}
      </div>
      {film ? (
        <>
          <div className="stages">
            {(['theater', 'rental', 'subscription'] as const).map((key) => (
              <div key={key}>
                <span>{stages[key]}</span>
                <strong>
                  {s.dates?.[key]
                    ? dateLabel(s.dates[key]!, { month: 'short', day: 'numeric', year: 'numeric' })
                    : key === 'subscription' && s.streaming?.length
                      ? 'Now on ' + s.streaming.join(', ')
                      : 'Unannounced'}
                </strong>
              </div>
            ))}
          </div>
          <label>
            Notify me for{' '}
            <select
              className="feature-select"
              value={choice.notify || 'first'}
              onChange={(e) => save({ notify: e.target.value })}
            >
              <option value="first">First digital release</option>
              <option value="subscription">Subscription only</option>
              <option value="both">Rental and subscription</option>
            </select>
          </label>
          {!!s.streaming?.length && (
            <a className="text-link" href={s.offerUrl} target="_blank" rel="noreferrer">
              Streaming on {s.streaming.join(', ')} · JustWatch India ↗
            </a>
          )}
        </>
      ) : (
        <>
          <label>
            <input type="checkbox" checked={!!choice.binge} onChange={(e) => save({ binge: e.target.checked })} />{' '}
            Only alert me when a full season is out
          </label>
          {full.length > 0 ? (
            <p>Full seasons available · {full.join(', ')}</p>
          ) : (
            choice.binge && <p>Waiting for a confirmed finale or a full episode count.</p>
          )}
        </>
      )}
      {s.dates?.leaving && (
        <p className="accent">
          Leaving {s.platform} · {s.dates.leaving}
        </p>
      )}
      <details>
        <summary>Watch link and confirmed dates</summary>
        <p>Your dates take priority. Clear a date to use the provider’s listing.</p>
        <div className="lineup">
          {(Object.keys(stages) as Array<keyof typeof stages>)
            .filter((k) => film || k === 'leaving')
            .map((key) => (
              <label key={key}>
                {stages[key]}
                <input
                  type="date"
                  aria-label={stages[key]}
                  value={choice.dates?.[key] || ''}
                  onChange={(e) => save({ dates: { ...choice.dates, [key]: e.target.value } })}
                />
              </label>
            ))}
        </div>
        <form
          className="lineup"
          onSubmit={(e) => {
            e.preventDefault();
            save({ link });
          }}
        >
          <input
            type="url"
            pattern="https://.+"
            placeholder="https://…"
            aria-label="Direct watch link"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button className="small-button">Save link</button>
        </form>
      </details>
      {people.length > 0 && (
        <details>
          <summary>Follow cast and creators · {people.length}</summary>
          <div className="lineup">
            {people.map((p) => (
              <button
                className="chip"
                key={p}
                aria-pressed={guide.people.includes(p)}
                onClick={() => update({ people: toggle(guide.people, p) })}
              >
                {guide.people.includes(p) ? '✓ ' : '+ '}
                {p}
                {s.directors?.includes(p) ? ' · Director' : s.creators?.includes(p) ? ' · Creator' : ''}
              </button>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
export function MyServices({ guide, update }: Shared) {
  if (!guide.services.length) return null;
  return (
    <button className="chip" aria-pressed={guide.onlyMine} onClick={() => update({ onlyMine: !guide.onlyMine })}>
      {guide.onlyMine && <Check size={16} />} My services only
    </button>
  );
}
export function GuideSettings({ guide, update, shows }: Shared & { shows: Show[] }) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const labels: Record<string, string> = {
    dates: 'New dates and changes',
    subscription: 'Now included with subscription',
    binge: 'Full seasons',
    status: 'Renewals and status changes',
    leaving: 'Leaving in a week',
    people: 'People I follow',
    digest: 'Monday release digest',
  };
  const check = (key: 'motion' | 'contrast' | 'widget' | 'updates' | 'spotlight', label: string) => (
    <label>
      <input type="checkbox" checked={guide[key]} onChange={(e) => update({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <div className="settings-grid guide-settings">
      <section className="stack">
        <h2>Appearance</h2>
        <div className="lineup">
          <label>
            Theme
            <select value={guide.theme} onChange={(e) => update({ theme: e.target.value })}>
              <option value="system">System</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label>
            Layout
            <select value={guide.density} onChange={(e) => update({ density: e.target.value })}>
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </label>
          <label>
            Text size
            <select value={guide.scale} onChange={(e) => update({ scale: Number(e.target.value) })}>
              {[100, 115, 130, 150].map((s) => (
                <option key={s} value={s}>
                  {s}%
                </option>
              ))}
            </select>
          </label>
        </div>
        {check('contrast', 'Increase contrast')}
        {check('motion', 'Rotate featured titles and animate transitions')}
        <p>Mac Reduce Motion always takes priority.</p>
      </section>
      <section className="stack">
        <h2>My services</h2>
        <p>Filter the guide by listed services. Titles can still cost extra to rent.</p>
        <div className="lineup">
          {[...new Set([...services, ...guide.services, ...shows.flatMap((s) => s.platform.split(', '))])]
            .filter((name) => !name.includes('TBA'))
            .map((s) => (
              <button
                key={s}
                className="chip"
                aria-pressed={guide.services.includes(s)}
                onClick={() => update({ services: toggle(guide.services, s) })}
              >
                <Service name={s} />
              </button>
            ))}
        </div>
        <MyServices guide={guide} update={update} />
      </section>
      <section className="stack">
        <h2>People I follow</h2>
        <p>Match names in incoming cast and crew credits. You can also follow someone from a title.</p>
        <form
          className="lineup"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) update({ people: [...new Set([...guide.people, name.trim()])] });
            setName('');
          }}
        >
          <input
            placeholder="Actor, director or creator"
            aria-label="Person to follow"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="small-button">Follow</button>
        </form>
        <div className="lineup">
          {guide.people.map((p) => (
            <button
              className="chip"
              aria-label={'Unfollow ' + p}
              key={p}
              onClick={() => update({ people: toggle(guide.people, p) })}
            >
              {p} ×
            </button>
          ))}
        </div>
      </section>
      <section className="stack">
        <h2>Alert types</h2>
        <p>
          Turn on Mac reminders below to receive notifications. Use title details to add a confirmed leaving date or
          request full-season alerts.
        </p>
        {Object.entries(labels).map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={guide.alerts[key]}
              onChange={(e) => update({ alerts: { ...guide.alerts, [key]: e.target.checked } })}
            />
            {label}
          </label>
        ))}
      </section>
      {hasDesktop() && (
        <section className="stack">
          <h2>On this Mac</h2>
          {check('widget', 'Show the desktop release panel')}
          {check('spotlight', 'Include my library in Spotlight')}
          {check('updates', 'Check GitHub for updates daily')}
          <button
            className="small-button"
            onClick={() =>
              desktop('updates')
                .then((r) => setMessage(r.message))
                .catch((e) => setMessage(e.message))
            }
          >
            Check for updates
          </button>
          <p role="status">{message}</p>
        </section>
      )}
      <section className="stack">
        <h2>About Next Up · 3.0</h2>
        <p>Personal TV and movie guide. Your library and preferences stay in local SQLite.</p>
        <details>
          <summary>What’s new</summary>
          <p>
            3.0 · Personal Home, streaming windows, followed people, watch history, ratings, service filters and Mac
            shortcuts.
          </p>
          <p>2.5 · Indian OTT movies, movie recommendations and calendar releases.</p>
        </details>
        <p>⌘K Search · ⌘1–8 Navigate · ⌘R Refresh · Esc Close · Shift F10 Title actions</p>
      </section>
    </div>
  );
}
type Actions = {
  shows: Show[];
  today: string;
  open: (id: number) => void;
  go: (tab: string) => void;
  add: (id: number, name: string) => void;
  save: (input: WatchAction, name: string) => void;
  Poster: ComponentType<{ show: { name: string; poster: string | null } }>;
  menu: (id: number) => void;
};
function Rail({ title, children, more }: { title: string; children: ReactNode; more?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (direction: number) => {
    const row = ref.current;
    if (row) row.scrollBy({ left: direction * row.clientWidth * 0.85 });
  };
  return (
    <section className="rail">
      <div className="section-heading">
        <h2>{title}</h2>
        <div className="lineup">
          {more && (
            <button className="text-link" onClick={more}>
              See all <ArrowRight size={15} />
            </button>
          )}
          <button className="icon-button" aria-label={'Scroll ' + title + ' left'} onClick={() => move(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button className="icon-button" aria-label={'Scroll ' + title + ' right'} onClick={() => move(1)}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="strip" ref={ref}>
        {children}
      </div>
    </section>
  );
}
export function Home({
  guide,
  shows,
  today,
  open,
  go,
  add,
  save,
  Poster,
  events,
  menu,
  search,
  saved,
}: Actions & { guide: Guide; events: ActivityEvent[]; search: () => void; saved: Show[] }) {
  const [feature, setFeature] = useState(0);
  const [held, setHeld] = useState(false);
  const [hover, setHover] = useState(false);
  const [feed, setFeed] = useState<RecommendationResponse>();
  const [offline, setOffline] = useState(false);
  const selection = JSON.stringify([
    shows.map((s) => s.id),
    guide.people,
    guide.onlyMine,
    guide.services,
    guide.titles,
    saved.map((s) => s.id),
  ]);
  useEffect(() => {
    const c = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch('/api/recommendations?region=all', { signal: c.signal });
        if (!response.ok) throw Error();
        const result: RecommendationResponse = await response.json();
        if (!c.signal.aborted) {
          setFeed(result);
          setOffline(!!result.catalog.error);
          if (result.catalog.syncing) timer = setTimeout(refresh, 4000);
        }
      } catch {
        if (!c.signal.aborted) setOffline(true);
      }
    }
    refresh();
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [selection, today]);
  const rows = shows
    .filter((s) => !paused(s))
    .map((s) => {
      const day = showToday(s, today),
        movie = s.mediaType === 'movie';
      const status = personalStatus(s, today);
      const progress = progressFor(s.episodes, s.watch?.watched, day);
      const pending = progress.next;
      const latest = releaseEntries(s)
        .filter((e) => e.date <= day && e.kind !== 'theater')
        .at(-1);
      const next = nextEpisode(s, today);
      const full = finishedSeasons(s, day);
      const ready = movie
        ? s.choice?.notify === 'subscription'
          ? subscribed(s, day)
          : !!(latest || subscribed(s, day))
        : !!pending && (!s.choice?.binge || full.includes(pending.season));
      const label = movie
        ? subscribed(s, day)
          ? 'Included with subscription'
          : latest?.name || 'Movie'
        : pending
          ? episodeCode(pending) + (full.includes(pending.season) ? ' · Full season' : '')
          : showState(s, today).label;
      return {
        s,
        day,
        label,
        status,
        pending,
        latest,
        next,
        ready:
          ready && status !== 'watched' && status !== 'waiting' && (!s.dates?.leaving || s.dates.leaving >= day),
      };
    });
  const ready = rows
    .filter((r) => r.ready)
    .sort((a, b) => (b.latest?.date || '').localeCompare(a.latest?.date || ''));
  const continuing = ready.filter((r) => r.status === 'watching');
  const fresh = ready.filter((r) => r.latest && daysAway(r.day, r.latest.date) < 7);
  const coming = rows
    .filter((r) => r.next && r.next.date > r.day)
    .sort((a, b) => a.next!.date.localeCompare(b.next!.date));
  const waiting = rows.filter(
    (r) =>
      r.s.mediaType === 'movie' &&
      r.status !== 'watched' &&
      !subscribed(r.s, r.day) &&
      (!r.s.premiereDate || r.s.access === 'rental' || r.s.choice?.notify === 'subscription'),
  );
  const soon = (r: (typeof rows)[number]) =>
    r.next
      ? (r.next.movie ? r.next.name : r.next.number === 1 ? 'Season ' + r.next.season : episodeCode(r.next)) +
        ' · ' +
        relativeDate(r.next.date, r.day)
      : r.label;
  const features = Array.from(
    new Map(
      [...fresh, ...continuing, ...coming, ...ready, ...rows.filter((r) => r.status !== 'watched')].map((r) => [
        r.s.id,
        r,
      ]),
    ).values(),
  ).slice(0, 5);
  const count = features.length;
  const current = features[feature % count];
  const [reduced, setReduced] = useState(matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(mq.matches);
    mq.addEventListener('change', change);
    return () => mq.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (held || hover || reduced || !guide.motion || count < 2) return;
    const timer = setInterval(() => {
      if (!document.hidden && !document.querySelector('dialog[open]')) setFeature((i) => (i + 1) % count);
    }, 11000);
    return () => clearInterval(timer);
  }, [count, held, hover, reduced, guide.motion]);
  const card = (r: (typeof rows)[number], label = r.label) => (
    <article className="tile" key={r.s.id}>
      <button
        className="art"
        onClick={() => open(r.s.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          menu(r.s.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'F10' && e.shiftKey) {
            e.preventDefault();
            menu(r.s.id);
          }
        }}
      >
        <Poster show={r.s} />
        <strong>{r.s.name}</strong>
        <span>{label}</span>
        <Service name={r.s.platform} />
      </button>
      {r.ready && (
        <button
          className="quick"
          aria-label={'Mark ' + r.s.name + ' ' + (r.pending ? episodeCode(r.pending) : 'movie') + ' watched'}
          title="Mark watched"
          onClick={() =>
            save(
              r.pending
                ? {
                    action: 'episode',
                    id: r.s.id,
                    episode: r.pending.season + ':' + r.pending.number,
                    watched: true,
                  }
                : { action: 'movie', id: r.s.id, watched: true },
              r.s.name,
            )
          }
        >
          <Check size={18} />
        </button>
      )}
    </article>
  );
  const candidates = (list: Recommendation[]) =>
    Array.from(
      new Map(
        list
          .filter(
            (p) =>
              ![...shows, ...saved].some((s) => s.id === p.id) &&
              (!guide.onlyMine || onServices(p, guide.services)),
          )
          .map((p) => [p.id, p]),
      ).values(),
    ).slice(0, 14);
  const indian = candidates(
    [...(feed?.browse || []), ...(feed?.browseRecent || [])].filter(
      (p) => p.region === 'IN' || p.availability?.some((a) => a.region === 'IN'),
    ),
  );
  const picks = candidates([...(feed?.picks || []), ...(feed?.recent || [])]);
  const people = candidates(
    [...(feed?.browse || []), ...(feed?.browseRecent || [])].filter((p) => followedPerson(p, guide.people)),
  );
  const pick = (p: Recommendation) => (
    <article className="tile" key={p.id}>
      <a className="art" target="_blank" href={p.sourceUrl} rel="noreferrer">
        <Poster show={p} />
        <strong>{p.name}</strong>
        <span>
          {p.anchorName
            ? 'Because you follow ' + p.anchorName + ' · ' + p.reason
            : p.premiereDate
              ? dateLabel(p.premiereDate)
              : p.language}
        </span>
        <Service name={p.platform} />
      </a>
      <button
        className="quick"
        aria-label={'Add ' + p.name}
        title="Add to library"
        onClick={() => add(p.id, p.name)}
      >
        <Plus size={18} />
      </button>
    </article>
  );
  return (
    <div className="home">
      {current ? (
        <section
          className="spot"
          aria-label="Featured titles"
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocus={(e) => {
            if (e.target.matches(':focus-visible')) setHeld(true);
          }}
        >
          {(current.s.backdrop || current.s.poster) && (
            <img
              className="backdrop"
              alt=""
              onError={(e) => (e.currentTarget.style.display = 'none')}
              key={current.s.id}
              src={(current.s.backdrop || current.s.poster)!}
            />
          )}
          <div className="spot-copy">
            <span className="eyebrow">
              <span className="tiny-dot" />
              {current.ready
                ? current.status === 'watching'
                  ? 'CONTINUE WATCHING'
                  : 'READY TO WATCH'
                : current.next
                  ? 'UP NEXT'
                  : 'IN YOUR LIBRARY'}
            </span>
            <h2>{current.s.name}</h2>
            <div className="lineup">
              <Service name={current.s.platform} />
              <span>{current.ready ? current.label : soon(current)}</span>
            </div>
            <p>{current.s.summary}</p>
            <div className="lineup">
              <button className="spot-action" onClick={() => open(current.s.id)}>
                <Clapperboard size={17} />
                View details
              </button>
              {current.ready && <WatchLink show={current.s} />}
            </div>
          </div>
          {count > 1 && (
            <div className="spot-nav">
              {features.map((r, i) => (
                <button
                  key={r.s.id}
                  aria-pressed={i === feature % count}
                  aria-label={'Show ' + r.s.name}
                  onClick={() => {
                    setFeature(i);
                    setHeld(true);
                  }}
                >
                  <i />
                </button>
              ))}
              {guide.motion && !reduced && (
                <button aria-label={held ? 'Resume rotation' : 'Pause rotation'} onClick={() => setHeld((h) => !h)}>
                  {held ? <Play size={15} /> : <Pause size={15} />}
                </button>
              )}
            </div>
          )}
        </section>
      ) : (
        <section className="empty-studio">
          <h2>{guide.onlyMine ? 'No matching titles' : 'Start your watchlist'}</h2>
          <button className="small-button" onClick={search}>
            Find shows and movies
          </button>
        </section>
      )}
      {!!ready.length && (
        <Rail title="Ready to watch" more={() => go('watch')}>
          {ready.map((r) => card(r))}
        </Rail>
      )}
      {!!fresh.length && (
        <Rail title="New this week">{fresh.map((r) => card(r, dateLabel(r.latest!.date) + ' · ' + r.label))}</Rail>
      )}
      {!!continuing.length && <Rail title="Continue watching">{continuing.map((r) => card(r))}</Rail>}
      {!!coming.length && (
        <Rail title="Coming soon" more={() => go('calendar')}>
          {coming.map((r) => card(r, soon(r)))}
        </Rail>
      )}
      {!!people.length && <Rail title="People you follow">{people.map(pick)}</Rail>}
      {!!indian.length && (
        <Rail title="Indian OTT" more={() => go('recommendations')}>
          {indian.map(pick)}
        </Rail>
      )}
      {!!picks.length && (
        <Rail title="Picked for you" more={() => go('recommendations')}>
          {picks.map(pick)}
        </Rail>
      )}
      {!!waiting.length && (
        <Rail title="Waiting for OTT">
          {waiting.map((r) => card(r, r.s.access === 'rental' ? 'Subscription pending' : 'Date pending'))}
        </Rail>
      )}
      {offline && <p className="muted">Some discovery sources are offline. Saved dates are still available.</p>}
      {!!events.length && (
        <section className="stack updates">
          <h2>Latest updates</h2>
          {events.slice(0, 3).map((e) => (
            <button key={e.id} onClick={() => go('activity')}>
              {e.title}
              <ArrowRight size={16} />
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
export function HistoryPage({
  history,
  shows,
  open,
}: {
  history: HistoryItem[];
  shows: Show[];
  open: (id: number) => void;
}) {
  const now = String(new Date().getFullYear());
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const marks = history
    .flatMap((s) => Object.entries(s.marks).map(([mark, date]) => ({ s, mark, date })))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const years = [...new Set([now, ...marks.flatMap((m) => (m.date ? [m.date.slice(0, 4)] : []))])].sort().reverse();
  const selected = marks.filter((m) => !year || m.date?.startsWith(year));
  const list = selected.filter((m) => !month || m.date?.startsWith(month));
  const films = list.filter((m) => m.mark === 'movie').length;
  const minutes = list.reduce((sum, m) => sum + (m.s.lengths[m.mark] || m.s.runtimeMinutes || 0), 0);
  const seasonKeys = new Set(
    list.filter((m) => m.mark !== 'movie').map((m) => m.s.id + ':' + m.mark.split(':')[0]),
  );
  const complete = [...seasonKeys].filter((key) => {
    const [id, num] = key.split(':').map(Number);
    const show = shows.find((s) => s.id === id);
    if (!show || !finishedSeasons(show, '9999-12-31').includes(num)) return false;
    const counts = show.episodes.filter((e) => e.season === num && !e.premiereOnly && e.number);
    const record = history.find((s) => s.id === id);
    if (!record || !counts.every((e) => num + ':' + e.number in record.marks)) return false;
    const finished = counts
      .map((e) => record.marks[num + ':' + e.number])
      .filter(Boolean)
      .sort()
      .at(-1);
    return !(month || year) || finished?.startsWith(month || year);
  });
  const titles = [...new Set(list.map((m) => m.s))];
  const grouped = new Map<string, { s: HistoryItem; date: string | null; label: string; count: number }>();
  for (const { s, mark, date } of list) {
    const label = mark === 'movie' ? 'Movie' : 'Season ' + mark.split(':')[0];
    const key = [s.id, date, label].join('/');
    grouped.set(key, { s, date, label, count: 1 + (grouped.get(key)?.count || 0) });
  }
  function bars(title: string, values: string[], calendar = false) {
    const freq = new Map<string, number>();
    for (const v of values) freq.set(v, (freq.get(v) || 0) + 1);
    const ordered = [...freq]
      .sort((a, b) => (calendar ? b[0].localeCompare(a[0]) : b[1] - a[1]))
      .slice(0, calendar ? 12 : 5);
    return (
      <section className="stack">
        <h3>{title}</h3>
        {ordered.length ? (
          ordered.map(([name, total]) => (
            <div className="meter" key={name}>
              <span>{name}</span>
              <meter min={0} max={Math.max(...freq.values())} value={total} aria-label={name} />
              <strong>{total}</strong>
            </div>
          ))
        ) : (
          <p>Waiting for more data</p>
        )}
      </section>
    );
  }
  return (
    <div className="stack history-page">
      <div className="lineup">
        <select
          aria-label="History year"
          className="feature-select"
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setMonth('');
          }}
        >
          <option value="">All time</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <select
          className="feature-select"
          aria-label="History month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        >
          <option value="">All months</option>
          {[...new Set(selected.flatMap((m) => (m.date ? [m.date.slice(0, 7)] : [])))].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <button
          className="chip"
          onClick={() => {
            setYear(now);
            setMonth('');
          }}
        >
          My {now} Wrapped
        </button>
      </div>
      <div className="recap">
        <span className="eyebrow">{month || year || 'ALL TIME'} · NEXT UP</span>
        <h2>{year && !month ? year + ' Wrapped' : 'Your viewing history'}</h2>
        <div className="stats">
          {[
            [films, 'Movies'],
            [complete.length, 'Seasons completed'],
            [seasonKeys.size, 'Seasons started or continued'],
            [list.length - films, 'Episodes'],
            [Math.round(minutes / 6) / 10, 'Estimated hours'],
          ].map(([n, label]) => (
            <div key={label}>
              <strong>{n}</strong>
              {label}
            </div>
          ))}
        </div>
        <p>Hours use known runtimes. Older checkmarks without dates appear only in All time.</p>
      </div>
      <div className="guide-settings">
        {bars(
          'Favorite genres',
          titles.flatMap((s) => s.genres),
        )}
        {bars(
          'Top services',
          titles.flatMap((s) => s.platform.split(', ')),
        )}
        {bars(
          'Languages',
          titles.flatMap((s) => (s.language ? [s.language] : [])),
        )}
        {bars(
          'Movies and episodes by month',
          selected.flatMap((m) => (m.date ? [m.date.slice(0, 7)] : [])),
          true,
        )}
      </div>
      <h2>Watch log</h2>
      {!list.length && <p>Mark a movie, season or episode watched to see it here.</p>}
      {[...grouped].map(([key, { s, date, label, count }]) => (
        <button
          key={key}
          className="log-item"
          disabled={!shows.some((show) => show.id === s.id)}
          onClick={() => open(s.id)}
        >
          <strong>{s.name}</strong>
          <span>
            {label}
            {label !== 'Movie' ? ' · ' + count + ' ep' : ''}
          </span>
          <span>{date || 'Undated'}</span>
        </button>
      ))}
    </div>
  );
}
