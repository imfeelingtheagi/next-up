import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPremiereCards } from './premiere-cards.mjs';

const today = { US: '2026-11-20', IN: '2026-11-21' };
const cutoffs = { US: '2026-09-21', IN: '2026-09-22' };
function show(id, name, date, settings = {}) {
  return {
    id, name, premiereDate: date, sourceUrl: 'https://www.tvmaze.com/shows/' + id,
    region: 'US', platform: 'Netflix', genres: [], ...settings,
  };
}

test('matching regional releases share a card and one date state, and keep the matching services for the selected region', () => {
  const us = show(22, 'The Trail', '2026-11-20');
  const india = show(24, 'The Trail', '2026-11-20', { region: 'IN', platform: 'JioHotstar', source: 'OTTweek',
    sourceUrl: 'https://ottweek.com/title/tv/247-the-trail' });
  const followed = [{ ...india, id: 25, platform: 'Prime Video' }];
  const all = buildPremiereCards([us, india], followed, [], {}, 'all', today, cutoffs);
  assert.equal(all.upcoming.length, 1);
  assert.equal(all.recent.length, 0);
  assert.equal(all.upcoming[0].id, 25);
  assert.equal(all.upcoming[0].releaseSources.length, 2);
  assert.deepEqual(all.upcoming[0].availability, [
    { region: 'IN', platform: 'JioHotstar' }, { region: 'US', platform: 'Netflix' },
  ]);
  const indian = buildPremiereCards([us, india], followed, [], {}, 'IN', today, cutoffs);
  assert.equal(indian.upcoming.length, 0);
  assert.deepEqual(indian.recent[0].availability, [{ region: 'IN', platform: 'JioHotstar' }]);
});

test('different dates, seasons, and conflicting source identities retain distinct cards', () => {
  const base = show(1, 'Corner Store', '2026-11-24', { returning: true, releaseSeason: 2 });
  const otherSeason = { ...base, releaseSeason: 3 };
  const otherDate = { ...base, premiereDate: '2026-11-30' };
  const sameName = show(10, 'Corner Store', '2026-11-24', { returning: true, releaseSeason: 2 });
  const { upcoming } = buildPremiereCards([base, otherSeason, otherDate, sameName], [], [], {}, 'all', today, cutoffs);
  assert.equal(upcoming.length, 4);
});
