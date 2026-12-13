import { Bookmark, CalendarDays, Check, Clock3, Plus } from 'lucide-react';
import { dateLabel, relativeDate } from './lib/dates';
import { movieLabel } from '../local/media.mjs';
import type { Show, WatchAction } from './lib/types';

export function MovieDetails({ movie, today, busy, onSave }: {
  movie: Show;
  today: string;
  busy: boolean;
  onSave: (action: WatchAction, name: string) => Promise<boolean>;
}) {
  const watched = movie.watch?.watched.includes('movie');
  const saved = movie.watch?.mode === 'later';
  const date = movie.premiereDate;
  return <>
    {movie.cast?.length ? <p className="movie-credits">{movie.cast.join(' · ')}</p> : null}
    <section className="next-release-box movie-date" aria-label="India streaming date">
      {date ? <CalendarDays size={24} /> : <Clock3 size={24} />}
      <div>
        <span>INDIA · {movieLabel(movie).toUpperCase()}</span>
        <h3>{date ? dateLabel(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : movie.streaming?.length?'Streaming now':'OTT date unknown'}</h3>
        <p>{date ? [movie.platform, date >= today ? relativeDate(date, today) : 'Released'].join(' · ')
          : movie.streaming?.length?movie.streaming.join(', '):'We’ll check the India streaming calendar for this film.'}</p>
        {movie.access === 'rental' && !movie.dates?.subscription && !movie.streaming?.length && <p>Rental costs extra. A subscription date hasn’t been listed.</p>}
      </div>
    </section>
    <div className="watch-choice">
      <button className="small-button watch-mark" aria-pressed={!!watched} disabled={busy}
        onClick={() => onSave({ id: movie.id, action: 'movie', watched: !watched }, movie.name)}>
        <Check size={15} />{watched ? 'Mark unwatched' : 'Mark watched'}
      </button>
      {!watched && <button className="small-button" disabled={busy}
        onClick={() => onSave({ id: movie.id, action: saved ? 'start' : 'save-later' }, movie.name)}>
        {saved ? <><Plus size={14} />Track movie</> : <><Bookmark size={14} />Save for Later</>}
      </button>}
    </div>
  </>;
}
