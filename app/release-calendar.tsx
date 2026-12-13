'use client';

import { useMemo, useState, type ComponentType } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { releaseEntries } from '../local/media.mjs';
import { dateLabel, dayDate, daysAway, episodeCode, showToday } from './lib/dates';
import { watchKey } from '../local/watch-progress.mjs';
import type { Episode, Show } from './lib/types';

interface ReleaseGroup { show: Show; episodes: Episode[] }

interface Props {
  shows: Show[];
  today: string;
  month: string;
  onMonth: (month: string) => void;
  range: string;
  onOpen: (id: number) => void;
  Poster: ComponentType<{ show: { name: string; poster: string | null } }>;
}

export function ReleaseCalendar({ shows, today, month, onMonth, range, onOpen, Poster }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [includePast, setIncludePast] = useState(true);
  const selectedDay = selected?.startsWith(month) ? selected : null;
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  const firstDay = dayDate(`${month}-01`).getUTCDay();
  const groups = useMemo(() => {
    const byDate = new Map<string, Map<string, ReleaseGroup>>();
    for (const show of shows) {
      const local = showToday(show, today);
      for (const episode of releaseEntries(show)) {
        if (!episode.date.startsWith(month) || (!includePast && episode.date < local)) continue;
        if (range === 'week' && (episode.date < local || daysAway(episode.date, local) >= 7)) continue;
        if (range === 'month' && !episode.date.startsWith(local.slice(0, 7))) continue;
        let day = byDate.get(episode.date);
        if (!day) {
          day = new Map();
          byDate.set(episode.date, day);
        }
        const key = `${show.id}:${episode.season}:${episode.kind||''}`;
        let batch = day.get(key);
        if (!batch) {
          batch = { show, episodes: [] };
          day.set(key, batch);
        }
        batch.episodes.push(episode);
      }
    }
    return byDate;
  }, [shows, month, today, range, includePast]);

  const dates = [...groups.keys()].sort().filter(date => !selectedDay || date === selectedDay);
  const total = dates.reduce((count, date) => count + (groups.get(date)?.size ?? 0), 0);
  const nextMonth = range === 'all' && shows.flatMap(show => releaseEntries(show).map(episode => episode.date))
    .filter(date => date >= today && date.slice(0, 7) > month).sort()[0]?.slice(0, 7);

  function goToMonth(value: string) {
    setSelected(null);
    onMonth(value);
  }

  function stepMonth(delta: number) {
    const date = dayDate(`${month}-01`);
    date.setUTCMonth(date.getUTCMonth() + delta);
    goToMonth(date.toISOString().slice(0, 7));
  }

  return <div className="calendar-layout">
    <section className="calendar-panel">
      <div className="calendar-toolbar">
        <h2>{dateLabel(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
        <div>
          <button className="small-button" onClick={() => goToMonth(today.slice(0, 7))}>Today</button>
          <button className="icon-button" onClick={() => stepMonth(-1)} aria-label="Previous month"><ChevronLeft size={20} /></button>
          <button className="icon-button" onClick={() => stepMonth(1)} aria-label="Next month"><ChevronRight size={20} /></button>
        </div>
      </div>
      <label className="calendar-past-toggle">
        <input type="checkbox" checked={includePast} onChange={event => setIncludePast(event.target.checked)} />
        Show past releases
      </label>
      <div className="calendar-grid weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span key={day}>{day}</span>)}</div>
      <div className="calendar-grid days">
        {Array.from({ length: firstDay }, (_, index) => <div className="calendar-spacer" key={`blank-${index}`} />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const date = `${month}-${String(index + 1).padStart(2, '0')}`;
          const releases = [...(groups.get(date)?.values() ?? [])];
          return <button key={date} className={`calendar-day ${date === today ? 'is-today' : ''} ${date === selectedDay ? 'selected' : ''} ${releases.length ? 'has-releases' : ''}`}
            aria-pressed={selectedDay === date} onClick={() => setSelected(selectedDay === date ? null : date)}>
            <span className="day-number">{index + 1}</span><span className="sr-only">{dateLabel(date,{month:"long",year:"numeric"})} · {releases.length} releases</span>
            <span className="day-shows">
              {releases.slice(0, 2).map(({ show, episodes }) => <span key={`${show.id}:${episodes[0].season}:${episodes[0].kind||''}`}
                className={episodes.some(episode => episode.movie || episode.number === 1) ? 'premiere-label' : ''}>
                {show.name}{episodes.length > 1 ? ` · ${episodes.length} ep` : ''}
              </span>)}
              {releases.length > 2 && <small>+{releases.length - 2} more</small>}
            </span>
            <span className="mobile-day-dots">{releases.slice(0, 3).map(({ show, episodes }) => <i key={`${show.id}:${episodes[0].season}:${episodes[0].kind||''}`} />)}</span>
          </button>;
        })}
      </div>
      <div className="calendar-legend"><span><i />Episode release</span><span><i className="premiere-dot" />Season or movie premiere</span></div>
    </section>

    <section className="month-releases">
      <div className="section-heading">
        <h2>{selectedDay ? dateLabel(selectedDay, { month: 'long', day: 'numeric' }) : 'This month'} <span className="count">{total}</span></h2>
        {selectedDay && <button className="text-link" onClick={() => setSelected(null)}>Show all</button>}
      </div>
      {dates.length ? dates.map(date => <div className="date-group" key={date}>
        <h3>{dateLabel(date, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
        {[...(groups.get(date)?.values() ?? [])].map(({ show, episodes }) => {
          const first = episodes[0];
          const released = date <= showToday(show, today);
          const isBatch = episodes.length > 1;
          const recorded = episodes.filter(episode => !episode.premiereOnly && episode.number !== null);
          const watched = recorded.filter(episode => show.watch?.watched.includes(watchKey(episode))).length;
          const progress = first.movie ? (show.watch?.watched.includes('movie') ? 'Watched' : released ? 'Released' : 'India · Movie') : released && show.watch?.mode === 'watching' && recorded.length
            ? watched === recorded.length ? 'Watched' : `${recorded.length - watched} unwatched` : null;
          return <button className="month-release" key={`${show.id}:${first.season}:${first.kind||''}`} onClick={() => onOpen(show.id)}>
            <Poster show={show} />
            <div><strong>{show.name}</strong><p>{first.movie ? first.name + ' · ' + (first.kind==='theater'?'India':show.platform) : isBatch ? `Season ${first.season} · ${episodes.length} episodes together` : episodeCode(first)}</p>
              {progress ? <span className="accent">{progress}</span> : date < today ? <span>Released</span> :
                episodes.some(episode => episode.movie || episode.number === 1) ? <span className="accent">Season premiere</span> : null}
            </div>
            <ChevronRight size={16} />
          </button>;
        })}
      </div>) : <div className="empty-note"><CalendarDays size={27} /><p>No release dates {selectedDay ? 'on this day' : 'this month'}.</p>
        {nextMonth && <button className="text-link" onClick={() => goToMonth(nextMonth)}>Jump to next releases</button>}
        {!nextMonth && month !== today.slice(0, 7) && <button className="text-link" onClick={() => goToMonth(today.slice(0, 7))}>Go to this month</button>}
      </div>}
    </section>
  </div>;
}
