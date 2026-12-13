import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseMovieWeek } from './india-premieres.mjs';
import { movieId } from './media.mjs';
import { buildRecommendationIndex, rankRecommendations } from './recommendations.mjs';
import { createStore } from './store.mjs';
import { startServer } from './server.mjs';

const week = '2026-12-14';
const now = new Date('2026-12-13T02:00:00Z');
const film = {
  id: 342, title: 'Bunker', type: 'movie', year: 2026, releaseDate: '2026-12-17',
  originalLanguage: 'hi', overview: 'A detective discovers a conspiracy in a dystopian underground city.',
  genres: ['Science Fiction', 'Mystery'], sourceIds: [26], availableRegions: ['IN'],
  topCast: ['R. Sharma'], directors: ['V. Joshi'],
};
const platforms = [
  {id: 26, slug: 'prime', regions: ['IN', 'US'], name: 'Prime Video'},
  {id: 354, slug: 'hotstar', regions: ['IN'], name: 'Hotstar'},
  {id: 11, slug: 'foreign', regions: ['US'], name: 'Foreign'},
];

function page(items) {
  const data = '1:' + JSON.stringify({platforms, items}) + '\n';
  return '<script>self.__next_f.push([1,' + JSON.stringify(data) + '])</script>';
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'next-up-movies-'));
  const databasePath = join(dir, 'movie.sqlite');
  let items = [];
  let offline = false;
  const tv = async path => {
    if (path === '/updates/shows?since=month') return {1:1};
    if (path === '/schedule/full' || path === '/shows?page=0') return [];
    throw new Error('Unexpected TV request ' + path);
  };
  const indiaFetch = async url => {
    if (offline) throw new Error('Offline');
    if (url.includes('/search?')) return '<a href="/title/movie/342-bunker"><div class="line-clamp-2">Bunker</div><div>2026</div></a>';
    if (url.includes('/week/' + week)) return page(items) + '<h2>0 new releases</h2>';
    if (url.includes('jiostar.com')) return '<rss></rss>';
    if (url.includes('aboutamazon.in')) return '<script>{"dateModified":"2026-11-12"}</script><div class="ArticlePage-articleBody"></div>';
    if (url.includes('netflix.com')) return '<script id="__NEXT_DATA__">{"props":{"pageProps":{"article":{}}}}</script>';
    return '<h2>0 new releases</h2>';
  };
  let store;
  let server;
  function reopen() {
    store?.close();
    store = createStore({databasePath,initialIds:[],tv,indiaFetch,now:()=>now});
    return store;
  }
  reopen();
  t.after(async () => {
    if (server) await server.close();
    else store.close();
    rmSync(dir, {recursive:true,force:true});
  });
  return {store, reopen, dir, setItems: rows => {items=rows;}, disconnect: () => {offline=true;},
    setServer: app => {server=app;}};
}

test('movie calendar keeps Indian streaming dates, combines providers and separates same-name films and series', () => {
  const movies = parseMovieWeek(page([
    film, {...film, sourceIds:[354,11]}, {...film, id:909}, {...film, type:'tv'},
    {...film, id:900, availableRegions:['US']}, {...film, id:901, sourceIds:[11]},
    {...film, id:902, releaseDate:'2026-12-21'}, {...film, id:903, releaseDate:'2026-02-31'},
    {...film, id:904, sourceIds:[]},
  ]), week);
  assert.equal(movies.length, 2);
  assert.equal(movies[0].id, movieId(film.id));
  assert.deepEqual(movies[0].availability.map(item=>item.platform), ['JioHotstar','Prime Video']);
  assert.deepEqual(movies[0].genres, ['Science-Fiction','Mystery']);
  assert.equal(movies[0].language,'Hindi');
  assert.notEqual(movies[0].id, movies[1].id);
});

test('undated movie → announcement → date move → offline restart preserves one calendar event and watch state', async t => {
  const f = fixture(t);
  const {store}=f;
  const {results:[result]}=await store.searchMovies('Bunker');
  assert.equal(result.premiereDate,undefined);
  assert.equal(result.year,'2026');
  const id=result.id;
  await store.addShow(id);
  await store.addShow(id);
  assert.equal(store.savedShows().length,1);
  await store.getShows(); // Finish the search-triggered calendar load before the provider publishes.
  assert(!store.calendar().includes('BEGIN:VEVENT'));
  await assert.rejects(store.updateWatch({id,action:'season',season:1}));
  f.setItems([film]);
  await store.getShows(true);
  assert.equal(store.response().activity[0].kind,'movie_announced');
  const first=store.calendar(id);
  assert.match(first,/DTSTART;VALUE=DATE:20261217/);
  assert.match(first,/SUMMARY:Bunker — OTT release · Prime Video/);
  assert(!/Season |episode |S0 E/i.test(first));
  const prefs = store.updatePreferences({reminders:{enabled:true,premiereDays:7}});
  const plan=store.desktopState().reminders;
  assert.equal(plan.length,1);
  assert.equal(new Date(plan[0].fireAt).getDate(),17);
  assert.match(plan[0].title,/OTT release today/);
  store.updatePreferences({...prefs,showReminders:{[id]:{premieres:false,episodes:true}}});
  assert.deepEqual(store.desktopState().reminders,[]);
  f.setItems([{...film,releaseDate:'2026-12-19',sourceIds:[354]}]);
  await store.getShows(true);
  await store.getShows(true);
  assert.deepEqual(store.response().activity.map(a=>a.kind),['date_changed','movie_announced']);
  assert.equal(store.calendar(id).match(/UID:.*/)[0],first.match(/UID:.*/)[0]);
  assert.match(store.calendar(id),/DTSTART;VALUE=DATE:20261219/);
  assert.equal(store.savedShows()[0].platform,'JioHotstar');
  await store.updateWatch({id,action:'movie',watched:true});
  const backup=store.exportBackup();
  assert.deepEqual(backup.watch.progress[id].watched,['movie']);
  const bad=structuredClone(backup);
  bad.shows[0].premiereDate='2026-02-31';
  assert.throws(()=>store.restoreBackup(bad),/movie/);
  store.removeShow(id);
  assert(!store.calendar().includes('Bunker'));
  f.disconnect();
  const restored=f.reopen();
  restored.restoreBackup(backup);
  assert.equal((await restored.getShows(true)).refreshFailures,1);
  assert.equal(restored.savedShows()[0].premiereDate,'2026-12-19');
  assert.deepEqual(restored.savedShows()[0].watch.watched,['movie']);
  await restored.updateWatch({id,action:'movie',watched:false});
  assert.deepEqual(restored.savedShows()[0].watch.watched,[]);
});

test('movie recommendations use TV interests, support feedback, and exclude saved and tracked movies', async t=>{
  const f=fixture(t);
  const {store}=f;
  await store.addShow(38052);
  f.setItems([film,{...film,id:343,title:'Another Bunker'}]);
  await store.searchMovies('Bunker');
  await store.getShows(true);
  const id=movieId(film.id);
  const picks=()=>store.getRecommendations(null,false,'IN','movie').picks;
  assert(picks().some(pick=>pick.id===id && pick.anchorName==='Silo'));
  assert.equal(store.getRecommendations(null,false,'US','movie').browse.length,0);
  assert.equal(store.getRecommendations(null,false,'IN','tv').browse.length,0);
  assert(store.getRecommendations(null,false,'','movie').picks.some(pick=>pick.id===id));
  store.saveRecommendationFeedback(id,'hide');
  assert(!picks().some(pick=>pick.id===id));
  store.saveRecommendationFeedback(id,'more');
  assert(picks().some(pick=>pick.id===id && pick.preferred));
  await store.updateWatch({id,action:'save-later'});
  assert(!store.calendar().includes('Bunker'));
  assert(!picks().some(pick=>pick.id===id));
  store.restoreBackup(store.exportBackup());
  assert.equal(store.response().watchLater[0].id,id);
  await store.updateWatch({id,action:'start'});
  assert.equal(store.response().watchLater.length,0);
  assert(store.calendar().includes('Bunker'));
  assert.deepEqual(store.getRecommendations(id,false,'','movie').picks.map(p=>p.id),[movieId(343)]);
  assert(!picks().some(pick=>pick.id===id));
});

test('a movie can recommend TV and films, with a place for matching movies even in a large TV catalog',()=>{
  const anchor={...film,name:'Bunker',id:movieId(1),mediaType:'movie',summary:film.overview,genres:['Mystery']};
  const tv=Array.from({length:32},(_,id)=>({id:id+1,name:'Series '+id,genres:['Mystery'],summary:film.overview,type:'Scripted'}));
  const other={id:movieId(2),name:'Film',mediaType:'movie',genres:['Drama'],directors:film.directors};
  const index=buildRecommendationIndex([...tv,other]);
  const picks=rankRecommendations(index,[anchor],{});
  assert(picks.some(result=>result.id===other.id && result.reason==='Directed by V. Joshi'));
  assert(picks.some(result=>result.id===1));
  assert.equal(picks.length,12);
});

test('movie search, live calendar, and watch API support large IDs and label rentals',async t=>{
  const f=fixture(t);
  writeFileSync(join(f.dir,'index.html'),'Local');
  const app=await startServer({store:f.store,port:0,calendarPort:0,webRoot:f.dir});
  f.setServer(app);
  const api=path=>fetch(app.url+path).then(r=>r.json());
  const post=(path,body)=>fetch(app.url+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const {results:[movie]}=await api('/api/search?media=movie&q=Ramayana');
  assert.equal(movie.access,'rental');
  assert.equal(movie.premiereDate,'2026-12-17');
  const id=movie.id;
  assert.equal((await post('/api/shows',{id})).status,200);
  const info=await api('/api/subscription?show='+id);
  const calendar=await fetch(info.url).then(r=>r.text());
  assert.match(calendar,/Paid rental/);
  assert.match(calendar,/JioHotstar/);
  assert.equal((await post('/api/watch',{id,action:'movie',watched:true})).status,200);
  assert.equal((await post('/api/watch',{id,action:'movie',watched:'no'})).status,400);
  assert.equal((await post('/api/shows',{id:movieId(999999)})).status,404);
  const {results:[vibe]}=await api('/api/search?media=movie&q=Vibe');
  assert.equal(vibe.premiereDate,'2026-11-13');
  assert.equal(vibe.platform,'Prime Video');
});
