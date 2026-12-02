import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createStore } from './store.mjs';
import { progressFor, seasonsFor } from './watch-progress.mjs';

const title = (id, name) => ({ id, name, genres: [], status: 'Running',
  url: `https://www.tvmaze.com/shows/${id}`, network: { name: 'Example', country: { code: 'US' } } });
const tvEpisode = (id, season, number, airdate) => ({ id, season, number, airdate, name: `Episode ${number}` });

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'next-up-watch-'));
  let now = new Date('2026-11-20T12:00:00Z');
  const shows = { 93: title(93, 'Weekly'), 94: title(94, 'Binge') };
  const episodes = {
    93: [tvEpisode(1, 1, 1, '2026-11-07'), tvEpisode(2, 1, 2, '2026-11-14'), tvEpisode(3, 1, 3, '2026-11-21')],
    94: [tvEpisode(4, 1, 1, '2025-08-08'), tvEpisode(5, 1, 2, '2025-08-08'),
      tvEpisode(6, 2, 1, '2026-08-08'), tvEpisode(7, 2, 2, '2026-08-08'), tvEpisode(8, 2, 3, '2026-08-08')],
  };
  const options = {
    databasePath: join(directory, 'store.sqlite'), initialIds: [], now: () => now,
    tv: async path => {
      const [, id, part] = path.match(/^\/shows\/(\d+)(?:\/(episodes|seasons))?$/);
      return part === 'seasons' ? [] : part === 'episodes' ? episodes[id] : shows[id];
    },
  };
  let store = createStore(options);
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
  return {
    get store() { return store; }, episodes,
    setDate(date) { now = new Date(date); },
    reopen() { store.close(); store = createStore(options); },
  };
}

test('weekly show leaves Caught up when its next episode releases, with past watched marks intact', async t => {
  const f = fixture(t);
  await f.store.addShow(93);
  assert.equal(f.store.response().shows[0].watch, null, 'following does not assume viewing progress');
  await f.store.updateWatch({ id: 93, action: 'caught-up' });
  let [show] = f.store.response().shows;
  assert.equal(progressFor(show.episodes, show.watch.watched, '2026-11-20').remaining.length, 0);
  await assert.rejects(f.store.updateWatch({ id: 93, action: 'episode', episode: '1:3', watched: true }), /already been released/);

  f.setDate('2026-11-21T12:00:00Z');
  f.reopen();
  [show] = f.store.response().shows;
  assert.equal(progressFor(show.episodes, show.watch.watched, '2026-11-21').next.number, 3);
  await f.store.updateWatch({ id: 93, action: 'episode', episode: '1:3', watched: true });
  await f.store.updateWatch({ id: 93, action: 'episode', episode: '1:3', watched: false });
  assert.deepEqual(f.store.response().shows[0].watch.watched, ['1:1', '1:2']);
});

test('an old binge release stays in the backlog and a checkpoint crosses seasons', async t => {
  const f = fixture(t);
  await f.store.addShow(94);
  await f.store.updateWatch({ id: 94, action: 'through', episode: '2:1' });
  let [show] = f.store.response().shows;
  assert.deepEqual(show.watch.watched, ['1:1', '1:2', '2:1']);
  assert.deepEqual(progressFor(show.episodes, show.watch.watched, '2026-11-20').remaining.map(e => e.number), [2, 3]);

  f.episodes[94][2].id = 99;
  await f.store.getShows(true);
  [show] = f.store.response().shows;
  assert.equal(progressFor(show.episodes, show.watch.watched, '2026-11-20').watchedCount, 3);
  await f.store.updateWatch({ id: 94, action: 'season', season: 2 });
  assert.equal(f.store.response().shows[0].watch.watched.length, 5);
});

test('saved-only titles stay off releases until started and round-trip in a backup', async t => {
  const f = fixture(t);
  await f.store.addShow(93);
  await f.store.updateWatch({ id: 93, action: 'caught-up' });
  await f.store.updateWatch({ id: 94, action: 'save-later' });
  assert.equal(f.store.response().shows.length, 1);
  assert.ok(!f.store.calendar(null, 500).includes('Binge'));
  assert.equal(f.store.response().watchLater[0].name, 'Binge');

  const backup = f.store.exportBackup();
  f.reopen();
  await f.store.updateWatch({ id: 94, action: 'start' });
  assert.equal(f.store.response().shows.length, 2);
  assert.equal(f.store.response().watchLater.length, 0);
  f.store.restoreBackup(backup);
  assert.equal(f.store.response().watchLater[0].id, 94);
  assert.deepEqual(f.store.response().shows[0].watch.watched, ['1:1', '1:2']);
  await f.store.updateWatch({ id: 94, action: 'remove-later' });
  assert.equal(f.store.response().watchLater.length, 0);
});

test('a premiere announcement alone never counts as a watchable episode', () => {
  const fake = { id: -1, season: 2, number: 1, date: '2026-11-01', premiereOnly: true };
  const real = { id: 3, season: 1, number: 2, date: '2026-10-31' };
  assert.deepEqual(progressFor([fake, real], [], '2026-11-20').remaining, [real]);
});

test('season checkmarks can skip a season and leave an airing season untouched', async t => {
  const f = fixture(t);
  f.episodes[94].push(tvEpisode(9, 3, 1, '2026-11-19'), tvEpisode(10, 3, 2, '2026-11-25'));
  await f.store.addShow(94);
  const toggle = (season, watched) => f.store.updateWatch({ id: 94, action: 'season', season, watched });
  const today = '2026-11-20';
  const states = () => {
    const [show] = f.store.response().shows;
    return seasonsFor(show.episodes, show.watch.watched, today).map(season => [season.number, season.checked, season.airing]);
  };
  await toggle(1, true);
  assert.deepEqual(states(), [[1, true, false], [2, false, false], [3, false, true]]);
  await toggle(2, true);
  assert.deepEqual(states(), [[1, true, false], [2, true, false], [3, false, true]]);
  f.reopen();
  await toggle(2, false);
  assert.deepEqual(states(), [[1, true, false], [2, false, false], [3, false, true]]);

  await toggle(3, true);
  assert.deepEqual(states(), [[1, true, false], [2, false, false], [3, true, true]]);
  const [show] = f.store.response().shows;
  const released = seasonsFor(show.episodes, show.watch.watched, '2026-11-25');
  assert.equal(released[2].checked, false);
  assert.equal(released[2].watchedCount, 1);
});

test('an announced season is shown without becoming selectable as watched', () => {
  const fake = { id: -1, season: 3, number: 1, date: '2027-01-16', premiereOnly: true };
  assert.deepEqual(seasonsFor([fake], [], '2026-11-20'), [{
    number: 3, releasedCount: 0, watchedCount: 0, upcoming: '2027-01-16', checked: false, airing: false,
  }]);
});
