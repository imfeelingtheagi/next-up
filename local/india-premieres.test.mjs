import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStore } from './store.mjs';
import { parseJioStar, parseOttWeek } from './india-premieres.mjs';

const week = '2026-11-23';
const networkTitle = 'The Delhi Bunker';
const upcoming = '2026-11-27';

function ottPage(date = upcoming) {
  const title = {
    id: 3322, type:'tv', title:networkTitle, releaseDate:date, availableRegions:['IN'],
    overview:'A detective investigates a conspiracy under a city in a dystopian future.',
    originalLanguage:'hi', genres:['Sci-Fi & Fantasy', 'Mystery'],
    posterUrl:'https://image.tmdb.org/t/p/w500/a.jpg',
  };
  const foreign = { ...title, id:3323, title:'Foreign Only', availableRegions:['US'] };
  const hydrated = '2:["$","div",null,{"items":' + JSON.stringify([title, foreign]) + '}]\n';
  function article(id, name, platform, kind = 'New series') {
    return '<article><a href="/title/tv/' + id + '-test"></a><span class="card-badge right-2">' + kind + '</span>' +
      '<a href="/platform/' + platform + '">Watch</a><h3>' + name + '</h3><time dateTime="' + date + '">Nov 27</time></article>';
  }
  return '<script>self.__next_f.push([1,' + JSON.stringify(hydrated) + '])</script>' +
    article(3322, networkTitle, 'prime') + article(3322, networkTitle, 'netflix') +
    article(3322, networkTitle, 'hotstar') + article(3323, 'Foreign Only', 'prime') +
    article(3324, 'Mumbai Story', 'netflix', 'New season') + article(3325, 'Weekly Episode', 'hotstar', 'New episode') +
    '<article><a href="/title/movie/3326-test">Ignore A Movie</a><time dateTime="' + date + '"></time></article>';
}

const press = '<rss><channel><item><title>Kerala Stories, Premiering on JioHotstar and Asianet from December 14, 2026</title>' +
  '<link>https://www.jiostar.com/news/kerala-stories/</link><pubDate>Thu, 19 Nov 2026 11:34:26 +0000</pubDate>' +
  '<content:encoded><![CDATA[<p>The Malayalam television series follows a family.</p>]]></content:encoded></item></channel></rss>';

test('India sources accept dated series, tag the platform and language, and exclude movies, individual episodes and other markets', () => {
  const rows = parseOttWeek(ottPage(), week);
  assert.deepEqual(rows.map(row => [row.name,row.platform,row.releaseSeason]), [
    [networkTitle,'Prime Video',1], [networkTitle,'Netflix',1], [networkTitle,'JioHotstar',1],
    ['Mumbai Story','Netflix',0],
  ]);
  assert.equal(rows[0].language,'Hindi');
  assert.deepEqual(rows[0].genres,['Science-Fiction','Mystery']);
  assert.equal(rows[0].poster,'https://image.tmdb.org/t/p/w500/a.jpg');
  assert.deepEqual(parseOttWeek('<h2>0 new releases</h2>', week),[]);
  assert.throws(() => parseOttWeek('service unavailable', week));
  const [jio] = parseJioStar(press);
  assert.deepEqual([jio.name,jio.platform,jio.premiereDate,jio.language], ['Kerala Stories','JioHotstar','2026-12-14','Malayalam']);
});

test('official and calendar-only shows are browsable without a TVmaze record and keep calendar dates across offline refresh and restore', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'next-up-india-feed-'));
  const databasePath = join(dir, 'next-up.sqlite');
  let date = upcoming;
  let offline = false;
  let clock = new Date('2026-11-21T04:30:00Z');
  const calls = [];
  const tv = async path => {
    calls.push(path);
    if (path === '/schedule/full' || path === '/shows?page=0') return [];
    if (path === '/updates/shows?since=month') return {50:1};
    throw new Error('No record in TVmaze.');
  };
  const indiaFetch = async url => {
    if (offline) throw new Error('Offline');
    if (url.includes('/week/'+week)) return ottPage(date);
    if (url.includes('jiostar.com')) return press;
    if (url.includes('aboutamazon.in')) return '<script>{"dateModified":"2026-11-12"}</script><div class="ArticlePage-articleBody"></div>';
    if (url.includes('netflix.com')) return '<script id="__NEXT_DATA__">{"props":{"pageProps":{"article":{"rawPublishedDate":"2026-11-11","pageMetaDescription":"O Saathi Re, a series premiering December 4."}}}}</script>';
    return '<h2>0 new releases</h2>';
  };
  let store = createStore({databasePath, initialIds:[], now:()=>clock, tv, indiaFetch});
  t.after(() => { store.close(); rmSync(dir,{recursive:true,force:true}); });
  async function refresh(retry = false) {
    store.getRecommendations(null,retry,'IN');
    for (let attempt=0;attempt<100;attempt++) {
      await new Promise(resolve=>setTimeout(resolve,5));
      const results=store.getRecommendations(null,false,'IN');
      if (!results.catalog.syncing) return results;
    }
    assert.fail('India sources did not settle.');
  }
  const feed = await refresh();
  assert.equal(feed.catalog.error,null);
  assert.equal(feed.picks.length,0);
  assert.equal(feed.browse.length,4);
  assert.ok(feed.browse.some(show=>show.name==='O Saathi Re'&&show.source==='Netflix Newsroom'));
  let title = feed.browse.find(show=>show.name===networkTitle);
  assert.deepEqual(title.availability.map(item=>item.platform),['JioHotstar','Netflix','Prime Video']);
  assert.equal(title.releaseSources.length,1);
  const legacyId = parseOttWeek(ottPage(),week).find(show=>show.name===networkTitle&&show.id!==title.id).id;
  store.saveRecommendationFeedback(legacyId,'hide');
  assert.ok(!store.getRecommendations(null,false,'IN').browse.some(show=>show.name===networkTitle));
  store.saveRecommendationFeedback(legacyId,null);
  const returning = feed.browse.find(show=>show.returning);
  await store.updateWatch({id:legacyId,action:'save-later'});
  assert.equal(store.response().watchLater[0].name,networkTitle);
  title = store.getRecommendations(null,false,'IN').browse.find(show=>show.name===networkTitle);
  assert.equal(title.id,legacyId);
  assert.equal(title.availability.length,3);
  assert.ok(!store.calendar().includes(networkTitle));
  await store.addShow(title.id);
  await store.addShow(returning.id);
  assert.equal(store.getRecommendations(null,false,'all').browse.find(show=>show.name===networkTitle).id,legacyId);
  assert.ok(store.calendar().includes(networkTitle));
  assert.ok(store.calendar().includes('New season premiere'));
  assert.ok(!calls.some(path=>/^\/shows\/\d/.test(path)));
  date='2026-11-28';
  clock = new Date('2026-11-22T06:30:00Z');
  const rescheduled=await refresh();
  assert.equal(rescheduled.browse.find(show=>show.name===networkTitle).id,title.id);
  await store.getShows();
  assert.equal(store.savedShows().find(show=>show.id===title.id).episodes[0].date,date);
  assert.ok(store.response().activity.some(event=>event.newDate===date));
  store.saveRecommendationFeedback(title.id,'hide');
  assert.ok(!(await refresh()).browse.some(show=>show.id===title.id));
  const savedBackup=store.exportBackup();
  store.close();

  offline=true;
  store=createStore({databasePath,now:()=>clock,tv,indiaFetch});
  assert.equal(store.restoreBackup(savedBackup).showCount,2);
  assert.equal(store.savedShows().find(show=>show.id===title.id).poster,title.poster);
  const cached=await refresh(true);
  assert.ok(cached.catalog.error);
  assert.ok(cached.browse.some(show=>show.name==='Kerala Stories'));
  assert.equal(store.savedShows().find(show=>show.id===title.id).episodes[0].date,date);
});
