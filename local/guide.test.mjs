import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from './store.mjs';
import { cleanPreferences, calendarExport, reminderPlan } from './features.mjs';
import { parseFriday, parseOffers, mergeFilms } from './film-sources.mjs';
import { parseMovieWeek, platformLabel } from './india-premieres.mjs';
import { buildRecommendationIndex, rankRecommendations } from './recommendations.mjs';
import { cleanGuide, decorate, finishedSeasons, onServices, matchesMood, updateLog } from './guide.mjs';

const now = new Date('2026-12-13T04:00:00Z');
const movie = {
  id: 10000001,
  mediaType: 'movie',
  name: 'The Film',
  platform: 'Prime Video',
  region: 'IN',
  sourceUrl: 'https://example.org/film',
  access: 'rental',
  premiereDate: '2026-12-19',
  checkedAt: now.toISOString(),
  episodes: [],
};
const dates = { theater: '2026-12-17', rental: '2026-12-19', subscription: '2026-12-27' };
const prefs = (choice) =>
  cleanPreferences({
    reminders: { enabled: true, premiereDays: 0 },
    guide: { titles: { [movie.id]: { dates, ...choice } } },
  });
const tv = {
  id: 37,
  name: 'The Show',
  platform: 'Apple TV+',
  region: 'US',
  episodes: [
    { id: 1, season: 1, number: 1, date: '2026-12-13' },
    { id: 2, season: 1, number: 2, date: '2026-12-17' },
  ],
  seasons: [{ number: 1, order: 2 }],
  choice: { binge: true },
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'next-up-guide-'));
  const store = createStore({
    databasePath: join(dir, 'guide.sqlite'),
    initialIds: [],
    tv: async () => [],
    now: () => now,
  });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return store;
}
test('one calendar event per movie milestone, stable UIDs and separate alert choices', () => {
  for (const [notify, names] of [
    ['first', ['Paid rental']],
    ['subscription', ['Included with subscription']],
    ['both', ['Paid rental', 'Included with subscription']],
  ]) {
    const p = prefs({ notify });
    const s = decorate(movie, p.guide);
    const calendar = calendarExport([s], { now });
    assert.equal(new Set(calendar.match(/UID:.*/g)).size, 3);
    assert.match(calendar, /In theaters/);
    const plan = reminderPlan([s], p, now);
    assert.equal(plan.length, names.length);
    names.forEach((name, i) => assert(plan[i].title.includes(name)));
  }
  const p = prefs({ status: 'hold' });
  assert.deepEqual(reminderPlan([decorate(movie, p.guide)], p, now), []);
});
test('full season notices require a known count or finale and contiguous episodes', () => {
  assert.deepEqual(finishedSeasons(tv, '2026-12-13'), []);
  assert.deepEqual(finishedSeasons(tv, '2026-12-17'), [1]);
  assert.deepEqual(finishedSeasons({ ...tv, seasons: [{ number: 1 }] }, '2026-12-18'), []);
  assert.deepEqual(finishedSeasons({ ...tv, episodes: [tv.episodes[1]] }, '2026-12-18'), []);
  const plan = reminderPlan([tv], prefs({}), now);
  assert.equal(plan.length, 1);
  assert.match(plan[0].title, /ready to binge/);
});
test('watch history retains undated marks, undo only drops its own entry', () => {
  const log = {};
  updateLog(log, tv, { watched: ['1:1'] }, null);
  updateLog(log, tv, { watched: ['1:1', '1:2'] }, '2026-12-17');
  assert.deepEqual(log[37].marks, { '1:1': null, '1:2': '2026-12-17' });
  updateLog(log, tv, { watched: ['1:1'] }, '2026-12-18');
  assert.deepEqual(log[37].marks, { '1:1': null });
});
test('history, changes to a title, service selection and the weekly digest survive a backup', async (t) => {
  const store = fixture(t);
  const {
    results: [film],
  } = await store.searchMovies('Ramayana');
  await store.addShow(film.id);
  await store.updateWatch({ id: film.id, action: 'movie', watched: true });
  const settings = store.updatePreferences({
    reminders: { enabled: true },
    guide: {
      services: ['JioHotstar'],
      onlyMine: true,
      alerts: { digest: true },
      titles: { [film.id]: { rating: 'loved', dates: { subscription: '2026-12-18' } } },
    },
  });
  const backup = store.exportBackup();
  assert(backup.history[film.id].marks.movie);
  assert(store.desktopState().reminders.some((item) => item.id.startsWith('digest-')));
  await store.updateWatch({ id: film.id, action: 'movie', watched: false });
  assert(!store.response().history[film.id]);
  store.restoreBackup(backup);
  assert.deepEqual(store.response().preferences.guide, settings.guide);
  assert(store.response().history[film.id].marks.movie);
  assert.equal(store.savedShows()[0].dates.subscription, '2026-12-18');
  assert.throws(() => cleanGuide({ titles: { 1: { dates: { subscription: '2026-02-31' } } } }));
  assert.throws(() => cleanGuide({ titles: { 1: { link: 'file:///example' } } }));
});
test('JustWatch requires a year and title match and does not turn the production date into an OTT date', () => {
  const film = {
    '@type': 'Movie',
    '@id': 'https://www.justwatch.com/in/movie/movie',
    name: 'Movie',
    dateCreated: '2020-11-17',
    duration: 'PT1H32M',
  };
  const page =
    '<script type="application/ld+json">' +
    JSON.stringify({ '@graph': [film] }) +
    '</script>Currently you are able to watch &quot;Movie&quot; streaming on Amazon Prime Video, Amazon Prime Video with Ads.';
  const match = parseOffers(page, 'Movie', 2020, platformLabel);
  assert(!parseOffers(page, 'Movie', 2026, platformLabel));
  assert(!parseOffers(page, 'Other', 2020, platformLabel));
  assert.deepEqual(match.streaming, ['Prime Video']);
  assert.equal(match.runtimeMinutes, 92);
  assert.equal(match.premiereDate, undefined);
});
test('a second movie calendar adds providers without duplicate cards and handles the year boundary', () => {
  const page =
    '<article class="card" data-lang="Hindi" data-plat="Netflix"><a href="/title/the-film/"><span class="kind">Film</span><div class="pdate">Out Fri, Jan 1</div></a><h3>The Film</h3></article>';
  const films = parseFriday(page, '2026-12-30', (s) => s);
  assert.equal(films[0].premiereDate, '2027-01-01');
  const rows = mergeFilms([...films, { ...movie, year: '2027', availability: [{ platform: 'Prime Video' }] }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, movie.id);
  assert(onServices(rows[0], ['Netflix']));
  assert(onServices(tv, ['Apple TV']));
});
test('weekly movie listings recover provider IDs after a length-prefixed text chunk', () => {
  const data =
    '12:T5,hello14:' +
    JSON.stringify({ platforms: [{ id: 26, slug: 'prime', regions: ['IN'], name: 'Prime Video' }] }) +
    '\n23:' +
    JSON.stringify({
      items: [
        {
          id: 123,
          title: 'Film',
          type: 'movie',
          releaseDate: '2026-12-18',
          sourceIds: [26],
          availableRegions: ['IN'],
          runtimeMinutes: 98,
        },
      ],
    });
  const html = '<script>self.__next_f.push([1,' + JSON.stringify(data) + '])</script>';
  const rows = parseMovieWeek(html, '2026-12-14');
  assert.equal(rows[0].platform, 'Prime Video');
  assert.equal(rows[0].runtimeMinutes, 98);
});
test('taste and service choices change ranking before results are limited', () => {
  const comedy = {
    name: 'Comedy',
    platform: 'Netflix',
    language: 'Hindi',
    genres: ['Comedy', 'Romance'],
    summary: 'College friends fall in love.',
    runtimeMinutes: 95,
    mediaType: 'movie',
  };
  const index = buildRecommendationIndex([
    { ...comedy, id: 3 },
    { ...comedy, id: 4, platform: 'Prime Video' },
  ]);
  const followed = [
    { ...comedy, id: 1, choice: { rating: 'disliked' } },
    { ...comedy, id: 2, choice: { rating: 'loved' } },
  ];
  const [pick] = rankRecommendations(
    index,
    followed,
    {},
    { limit: 1, filters: { services: ['Prime Video'], mood: 'short' } },
  );
  assert.equal(pick.id, 4);
  assert.equal(pick.anchorName, 'Comedy');
  assert(matchesMood(pick, 'bollywood'));
  assert.deepEqual(rankRecommendations(index, followed.slice(0, 1), {}), []);
});
test('people are matched locally to upcoming TV credits and new release alerts are deduplicated', async (t) => {
  const path = mkdtempSync(join(tmpdir(), 'next-up-people-'));
  const calls = [];
  const show = {
    id: 97,
    name: 'Brand New',
    type: 'Scripted',
    genres: ['Comedy'],
    premiered: '2026-12-18',
    webChannel: { name: 'Netflix' },
  };
  const store = createStore({
    databasePath: join(path, 'local.sqlite'),
    initialIds: [],
    now: () => now,
    tv: async (endpoint) => {
      calls.push(endpoint);
      if (endpoint.startsWith('/updates')) return { 97: 1 };
      if (endpoint.startsWith('/shows?page=')) return [show];
      if (endpoint.startsWith('/shows/97?'))
        return { ...show, _embedded: { cast: [{ person: { name: 'Some Actor' } }] } };
      return [];
    },
  });
  t.after(() => {
    store.close();
    rmSync(path, { recursive: true, force: true });
  });
  store.updatePreferences({ reminders: { enabled: true }, guide: { people: ['Some Actor'] } });
  store.desktopState();
  await new Promise((resolve) => setImmediate(resolve));
  store.desktopState();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.desktopState().alerts[0]?.kind, 'people');
  assert.equal(store.desktopState().alerts.length, 1);
  assert(!calls.some((url) => url.includes('Actor')));
});
test('leaving dates produce opt-in reminders only for dated titles and respect quiet status', () => {
  const p = cleanPreferences({
    reminders: { enabled: true },
    guide: { titles: { 37: { dates: { leaving: '2026-12-23' } } } },
  });
  const s = decorate(tv, p.guide);
  const notices = () => reminderPlan([s], p, now).filter((x) => x.id.startsWith('leaving'));
  assert.equal(notices().length, 1);
  p.guide.alerts.leaving = false;
  assert.equal(notices().length, 0);
  p.guide.alerts.leaving = true;
  s.choice.status = 'dropped';
  assert.equal(notices().length, 0);
});
