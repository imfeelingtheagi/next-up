import { isMovieId } from './media.mjs';
import { cleanWatchState, watchEpisodes, watchKey } from './watch-progress.mjs';

export class WatchError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function createWatchStore(db, now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS watch_progress (
      show_id INTEGER PRIMARY KEY,
      mode TEXT NOT NULL CHECK (mode IN ('watching','later')),
      watched TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const read = db.prepare('SELECT mode, watched FROM watch_progress WHERE show_id=?');
  const write = db.prepare(`
    INSERT INTO watch_progress(show_id, mode, watched, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(show_id) DO UPDATE SET mode=excluded.mode, watched=excluded.watched, updated_at=excluded.updated_at
  `);
  const selectQueue = db.prepare(`
    SELECT c.data, w.watched FROM watch_progress w JOIN show_cache c ON c.show_id=w.show_id
    WHERE w.mode='later' ORDER BY w.updated_at DESC, w.show_id
  `);
  const deleteEntry = db.prepare('DELETE FROM watch_progress WHERE show_id=?');
  const isFollowed = db.prepare('SELECT 1 FROM followed_shows WHERE show_id=?');
  const queueIds = db.prepare("SELECT show_id FROM watch_progress WHERE mode='later' ORDER BY show_id");

  function stateFor(id) {
    const row = read.get(id);
    return row ? { mode: row.mode, watched: JSON.parse(row.watched) } : null;
  }

  function writeState(id, state) {
    write.run(id, state.mode, JSON.stringify(state.watched), now().toISOString());
    return state;
  }

  function queue() {
    return selectQueue.all().map(row => ({
      ...JSON.parse(row.data),
      watch: { mode: 'later', watched: JSON.parse(row.watched) },
    }));
  }

  function apply(show, input, today) {
    const current = stateFor(show.id);
    if (input.action === 'save-later') {
      if (current?.mode === 'later') return current;
      const count = db.prepare("SELECT COUNT(*) AS n FROM watch_progress WHERE mode='later'").get().n;
      if (count >= 100) throw new WatchError('Saved for Later can hold up to 100 titles.');
      return writeState(show.id, { mode: 'later', watched: current?.watched || [] });
    }

    if (input.action === 'remove-later') {
      if (current?.mode !== 'later') return current;
      if (current.watched.length) return writeState(show.id, { ...current, mode: 'watching' });
      deleteEntry.run(show.id);
      return null;
    }

    const watching = { mode: 'watching', watched: current?.watched || [] };
    if (input.action === 'start') {
      return writeState(show.id, watching);
    }

    if (show.mediaType === 'movie') {
      if (input.action !== 'movie' || typeof input.watched !== 'boolean') throw new WatchError('Choose a movie action.');
      return writeState(show.id, { ...watching, watched: input.watched ? ['movie'] : [] });
    }
    if (input.action === 'movie') throw new WatchError('Choose a movie.');
    const released = watchEpisodes(show.episodes).filter(episode => episode.date <= today);
    const marks = new Set(watching.watched);
    if (input.action === 'caught-up') {
      if (!released.length) throw new WatchError('There are no released episodes to mark watched.');
      for (const episode of released) marks.add(watchKey(episode));
    } else if (input.action === 'season') {
      const season = released.filter(episode => episode.season === input.season);
      if (!season.length) throw new WatchError('There are no released episodes in this season.');
      if (input.watched === false) {
        for (const mark of marks) {
          if (mark.startsWith(`${input.season}:`)) marks.delete(mark);
        }
      } else {
        for (const episode of season) marks.add(watchKey(episode));
      }
    } else {
      const target = released.findIndex(episode => watchKey(episode) === input.episode);
      if (target === -1) throw new WatchError('Choose an episode that has already been released.');
      if (input.action === 'through') {
        for (const episode of released.slice(0, target + 1)) marks.add(watchKey(episode));
      } else if (input.action === 'episode') {
        if (input.watched) marks.add(input.episode);
        else marks.delete(input.episode);
      }
    }
    return writeState(show.id, { ...watching, watched: [...marks] });
  }

  function backup() {
    const saved = queue();
    const active = db.prepare(`
      SELECT w.show_id FROM watch_progress w
      WHERE w.mode='later' OR EXISTS (SELECT 1 FROM followed_shows f WHERE f.show_id=w.show_id)
    `).all();
    return {
      saved: saved.map(({ watch, ...show }) => show),
      progress: Object.fromEntries(active.map(row => [row.show_id, stateFor(row.show_id)])),
    };
  }

  function restore(states) {
    db.exec('DELETE FROM watch_progress');
    for (const [id, state] of Object.entries(states)) writeState(Number(id), cleanWatchState(state, isMovieId(Number(id))));
  }

  return {
    stateFor, queue, apply, backup, restore,
    queueIds: () => queueIds.all().map(row => row.show_id),
    isFollowed: id => Boolean(isFollowed.get(id)),
  };
}
