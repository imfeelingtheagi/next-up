import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRecommendationIndex, rankRecommendations } from './recommendations.mjs';
import { createStore } from './store.mjs';
import { seed } from './catalog.mjs';

const show = (id, name, genres, summary) => ({ id, name, genres, summary, type: 'Scripted' });
const feedback = rating => ({ rating, updatedAt: seed.capturedAt });
const silo = show(38052, 'Silo', ['Drama', 'Science-Fiction', 'Mystery'],
  'Survivors in a silo deep underground investigate a conspiracy in a dystopian future.');
const monkey = show(56778, 'Bad Monkey', ['Drama', 'Comedy', 'Crime'],
  'A Florida detective investigates a severed arm and beachside corruption.');
const bunker = show(12, 'The Bunker', ['Drama', 'Science-Fiction', 'Mystery'],
  'Survivors in an underground bunker uncover a dystopian conspiracy.');
const corridor = show(13, 'The Corridor', ['Science-Fiction', 'Mystery'],
  'Survivors investigate dark secrets in an underground city in a dystopian future.');
const crimeComedy = show(32, 'Coastal Detectives', ['Drama', 'Comedy', 'Crime'],
  'A Florida detective investigates corruption and a mysterious death.');
const broadDrama = show(14, 'Council Meeting', ['Drama'], 'A painter opens a studio and starts a new career.');

test('focused and mixed rankings use meaningful matches, omit followed titles, and omit hidden picks', () => {
  const followed = [silo, monkey];
  const index = buildRecommendationIndex([...followed, bunker, corridor, crimeComedy, broadDrama]);
  const mixed = rankRecommendations(index, followed, { [bunker.id]: feedback('hide') });
  assert.ok(mixed.some(pick => pick.id === corridor.id && pick.anchorName === 'Silo'));
  assert.ok(mixed.some(pick => pick.id === crimeComedy.id && pick.anchorName === 'Bad Monkey'));
  assert.ok(mixed.every(pick => ![silo.id, monkey.id, bunker.id, broadDrama.id].includes(pick.id)));
  assert.equal(new Set(mixed.map(pick => pick.id)).size, mixed.length);

  const focused = rankRecommendations(index, followed, {}, { focusId: silo.id });
  assert.ok(focused.length);
  assert.ok(focused.every(pick => pick.anchorName === 'Silo'));
  assert.ok(focused.some(pick => pick.reason === 'Dystopian sci-fi'));
  assert.ok(!focused.some(pick => pick.id === crimeComedy.id));
});

test('more-like-this can surface a different theme without following the recommendation', () => {
  const golf = show(45, 'Golf Club', ['Comedy', 'Sports'], 'A washed-up golfer coaches an athletic prodigy.');
  const match = show(46, 'Golf Academy', ['Comedy', 'Sports'], 'A professional golfer coaches young talent.');
  const index = buildRecommendationIndex([silo, bunker, golf, match]);
  assert.ok(!rankRecommendations(index, [silo], {}).some(pick => pick.id === match.id));
  assert.ok(rankRecommendations(index, [silo], { [golf.id]: feedback('more') })
    .some(pick => pick.id === match.id && pick.anchorKind === 'liked'));
  assert.ok(!rankRecommendations(index, [silo], { [golf.id]: feedback('more') }, { focusId: silo.id })
    .some(pick => pick.id === match.id));
});

function providerShow(value, country = 'US') {
  return { ...value, url: `https://www.tvmaze.com/shows/${value.id}`,
    network: { name: 'Example Network', country: { code: country } } };
}

test('catalog and feedback persist locally and still work offline after restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'next-up-recommendations-'));
  const databasePath = join(dir, 'test.sqlite');
  const requests = [];
  const foreign = { ...bunker, id: 502, name: 'Foreign Bunker' };
  const tv = async path => {
    requests.push(path);
    if (path === '/updates/shows?since=month') return { 502: 1 };
    if (path === '/shows?page=2') return [providerShow(foreign, 'GB')];
    if (path === '/shows?page=1') return [];
    if (path === '/shows?page=0') return [bunker, corridor, crimeComedy].map(value => providerShow(value));
    throw new Error('Unexpected provider request.');
  };
  const options = { databasePath, initialIds: [silo.id, monkey.id], now: () => new Date(seed.capturedAt), recommendationPagePause: 1 };
  let store = createStore({ ...options, tv });
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

  assert.equal(store.getRecommendations().catalog.syncing, true);
  let state;
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    state = store.getRecommendations();
    if (!state.catalog.syncing) break;
  }
  assert.equal(state.catalog.error, null);
  assert.equal(state.catalog.count, 3);
  assert.deepEqual(requests, ['/updates/shows?since=month', '/shows?page=2', '/shows?page=1', '/shows?page=0']);
  assert.ok(state.picks.some(pick => pick.id === bunker.id));
  store.saveRecommendationFeedback(bunker.id, 'hide');
  store.saveRecommendationFeedback(corridor.id, 'more');
  const exported = store.exportBackup();
  assert.deepEqual(exported.recommendationFeedback, { [bunker.id]: feedback('hide'), [corridor.id]: feedback('more') });
  store.close();

  store = createStore({ ...options, tv: async () => { throw new Error('Offline'); } });
  assert.ok(!store.getRecommendations().picks.some(pick => pick.id === bunker.id));
  assert.equal(store.getRecommendations().hidden[0].name, bunker.name);
  store.saveRecommendationFeedback(bunker.id, null);
  assert.ok(store.getRecommendations().picks.some(pick => pick.id === bunker.id));
  store.restoreBackup(exported);
  assert.ok(!store.getRecommendations().picks.some(pick => pick.id === bunker.id));
  assert.throws(() => store.getRecommendations(999));
});

test('new premieres match both regions, merge TVmaze sources, and support tracking and offline discovery', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'next-up-premieres-'));
  const databasePath = join(directory, 'test.sqlite');
  let clock = new Date('2026-11-20T20:00:00Z'); // Nov 21 in India and Nov 20 in the US.
  const since = '2026-11-25';
  function candidate(id, name, extra) {
    return providerShow({ ...bunker, id, name, language: 'English', ...extra });
  }
  const us = candidate(180, 'North American Bunker');
  const netflixIndia = candidate(181, 'Underground Delhi', {
    language: 'Hindi', premiered: since, webChannel: { name: 'Netflix', country: null },
  });
  const localIndia = candidate(182, 'Mumbai Underground', { premiered: '2026-11-20' });
  localIndia.network.country.code = 'IN';
  const foreign = providerShow({ ...bunker, id: 183, name: 'Foreign Bunker' }, 'GB');
  const returning = candidate(184, 'Returning Bunker');
  const undated = candidate(185, 'Undated Bunker');
  const past = candidate(186, 'Old Bunker', { premiered: '2025-01-01' });
  function episode(show, { season = 1, number = 1, airdate = since } = {}) {
    return { season, number, airdate, _embedded: { show } };
  }
  const paths = [];
  const provider = async path => {
    paths.push(path);
    if (path === '/schedule/full') return [
      episode(us), episode(us), episode(foreign), episode(returning, { season: 2 }),
      episode(past), episode(undated, { airdate: null }),
    ];
    if (path === '/updates/shows?since=month') return { 186: 1 };
    if (path === '/shows?page=0') return [netflixIndia, localIndia, undated];
    if (path === '/shows/181') return netflixIndia;
    if (path === '/shows/181/episodes' || path === '/shows/181/seasons') return [];
    if (path === '/search/shows?q=Mumbai') return [{ show: localIndia }];
    throw new Error('Unexpected provider request.');
  };
  const options = { databasePath, initialIds: [silo.id], now: () => clock };
  let store = createStore({ ...options, tv: provider });
  t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });

  async function completed(retry = false) {
    store.getRecommendations(null, retry, 'all');
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      const response = store.getRecommendations(null, false, 'all');
      if (!response.catalog.syncing) return response;
    }
    assert.fail('Premiere refresh did not finish.');
  }

  const all = await completed();
  assert.equal(all.catalog.error, null);
  assert.deepEqual(all.picks.map(pick => pick.id).sort(), [180, 181]);
  assert.deepEqual(all.recent.map(pick => pick.id), [182]);
  assert.ok(all.picks.every(pick => pick.anchorName === 'Silo' && pick.premiereDate === since));
  assert.deepEqual(paths.sort(), ['/schedule/full', '/shows?page=0', '/updates/shows?since=month'].sort());
  assert.deepEqual(store.getRecommendations(silo.id, false, 'US').picks.map(pick => pick.id), [180]);
  assert.deepEqual(store.getRecommendations(null, false, 'IN').picks.map(pick => pick.id), [181]);
  assert.deepEqual((await store.searchShows('Mumbai')).map(result => result.id), [182]);
  store.saveRecommendationFeedback(181, 'hide');
  assert.equal(store.getRecommendations(null, false, 'IN').picks.length, 0);
  assert.equal(store.getRecommendations().hidden[0].name, netflixIndia.name);
  store.saveRecommendationFeedback(181, null);
  await store.updateWatch({ id: 181, action: 'save-later' });
  assert.equal(store.getRecommendations(null, false, 'IN').picks.length, 0);
  assert.equal(store.response().watchLater[0].episodes[0].date, since);
  assert.ok(!store.calendar(181).includes(netflixIndia.name));
  await store.addShow(181);
  assert.equal(store.savedShows().find(show => show.id === 181).region, 'IN');
  assert.ok(store.calendar(181).includes(netflixIndia.name));

  store.close();
  clock = new Date('2026-11-22T20:00:00Z');
  store = createStore({ ...options, tv: async () => { throw new Error('Offline'); } });
  assert.deepEqual(store.getRecommendations(null, false, 'US').picks.map(pick => pick.id), [180]);
  const offline = await completed();
  assert.ok(offline.catalog.error);
  assert.deepEqual(offline.picks.map(pick => pick.id), [180]);
  assert.deepEqual(offline.recent.map(pick => pick.id), [182]);
});
