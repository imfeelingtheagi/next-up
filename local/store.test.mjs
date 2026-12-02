import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from './store.mjs';
import { seed, normalize } from './catalog.mjs';
const initialNow = new Date(seed.capturedAt);
const rawShow={id:999999,name:'Local test show',webChannel:{name:'Apple TV',country:null},status:'Running',genres:['Drama'],url:'https://www.tvmaze.com/shows/999999',premiered:'2026-01-01'};
function setup(t,options={}) {
 const dir=mkdtempSync(join(tmpdir(),'next-up-store-'));
 const databasePath=join(dir,'tracker.sqlite');
 let store=createStore({databasePath,initialIds:[78665,56778,38052,84261,82227],now:()=>initialNow,...options});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 return {get store(){return store;},reopen(){store.close();store=createStore({databasePath,now:()=>initialNow,...options});return store;}};
}
test('starter list persists on disk and a deliberately empty list stays empty after restart',async t=>{
 const fixture=setup(t,{tv:()=>{throw new Error('Unexpected network call');}});
 const {shows}=await fixture.store.getShows();assert.equal(shows.length,5);
 fixture.store.removeShow(shows[0].id);
 assert.equal((await fixture.reopen().getShows()).shows.length,4);
 for(const show of shows)fixture.store.removeShow(show.id);
 assert.equal((await fixture.reopen().getShows()).shows.length,0);
});
test('add, duplicate add, remove, re-add and restart preserve the local list',async t=>{
 const calls=[];
 const tv=async path=>{calls.push(path);return path.endsWith('/episodes')?[]:path.endsWith('/seasons')?[{id:10,number:2,premiereDate:'2027-01-10'}]:rawShow;};
 const fixture=setup(t,{tv});
 await fixture.store.addShow(rawShow.id);await fixture.store.addShow(rawShow.id);
 let shows=(await fixture.reopen().getShows()).shows;
 assert.equal(shows.length,6);assert.equal(calls.length,3);
 assert.equal(shows.find(s=>s.id===rawShow.id).episodes[0].date,'2027-01-10');
 fixture.store.removeShow(rawShow.id);await fixture.store.addShow(rawShow.id);
 assert.equal((await fixture.store.getShows()).shows.length,6);
 assert.equal(calls.length,3,'undo should use saved metadata');
});
test('provider failure preserves cached dates and reports the stale refresh',async t=>{
 const fixture=setup(t,{now:()=>new Date(initialNow.getTime()+7*60*60*1000),tv:async()=>{throw new Error('Offline');}});
 const result=await fixture.store.getShows();
 assert.equal(result.shows.length,5);assert.equal(result.refreshFailures,5);
 assert.ok(result.shows.every(show=>show.checkedAt===seed.capturedAt));
});
test('refresh persists a newly announced season and its date',async t=>{
 const fixture=setup(t,{initialIds:[78665],now:()=>new Date(initialNow.getTime()+7*60*60*1000),tv:async path=>path.endsWith('/episodes')?[]:path.endsWith('/seasons')?[{id:11,number:3,premiereDate:'2027-06-01'}]:{...rawShow,id:78665}});
 const refreshed=await fixture.store.getShows();
 assert.equal(refreshed.refreshFailures,0);
 assert.equal(refreshed.shows[0].episodes[0].premiereOnly,true);
 assert.equal(refreshed.shows[0].episodes[0].date,'2027-06-01');
 assert.equal((await fixture.reopen().getShows()).shows[0].episodes[0].date,'2027-06-01');
});
test('search excludes non-US broadcast schedules',async t=>{
 const fixture=setup(t,{tv:async()=>[{show:rawShow},{show:{...rawShow,id:10,webChannel:null,network:{name:'Other',country:{code:'GB'}}}}]});
 assert.deepEqual((await fixture.store.searchShows('Local')).map(show=>show.id),[rawShow.id]);
});
test('no future dates are invented when the next season is unannounced',()=>{
 const show=normalize({...rawShow,_embedded:{episodes:[],seasons:[{id:1,number:2,premiereDate:null}]}},seed.capturedAt);
 assert.equal(show.episodes.length,0);
});
test('an imported empty list is kept empty on first launch',async t=>{
 const fixture=setup(t,{initialIds:[]});assert.equal((await fixture.store.getShows()).shows.length,0);
});
test('activity records date changes once and read acknowledgement clears the badge',async t=>{
 let current=new Date(initialNow.getTime()+7*60*60*1000);let date='2027-01-10';
 const fixture=setup(t,{initialIds:[78665],now:()=>current,tv:async path=>path.endsWith('/episodes')?[{id:999,season:3,number:1,name:'Premiere',airdate:date}]:path.endsWith('/seasons')?[]:{...rawShow,id:78665}});
 await fixture.store.getShows();assert.equal(fixture.store.response().activity.filter(e=>e.kind==='season_announced').length,1);
 current=new Date(current.getTime()+7*60*60*1000);date='2027-01-17';await fixture.store.getShows();
 assert.equal(fixture.store.response().activity.filter(e=>e.kind==='date_changed').length,1);
 current=new Date(current.getTime()+7*60*60*1000);await fixture.store.getShows();assert.equal(fixture.store.response().activity.filter(e=>e.kind==='date_changed').length,1);
 fixture.store.markActivityRead();assert.equal(fixture.store.response().unreadActivity,0);
});
test('restore validates first, saves a safety backup and can recover an intentionally empty list',async t=>{
 const fixture=setup(t);const original=fixture.store.exportBackup();const before=fixture.store.listBackups().length;
 assert.throws(()=>fixture.store.restoreBackup({version:2,followedIds:[99],shows:[]}));assert.equal(fixture.store.response().shows.length,5);assert.equal(fixture.store.listBackups().length,before);
 const restored=fixture.store.restoreBackup({version:2,followedIds:[],shows:[]});assert.equal(fixture.store.response().shows.length,0);assert.ok(restored.safetyBackup.startsWith('before-restore-'));
 fixture.store.restoreSaved(restored.safetyBackup);assert.equal(fixture.store.response().shows.length,5);
 fixture.store.restoreBackup(original);assert.equal(fixture.reopen().response().shows.length,5);
 assert.throws(()=>fixture.store.restoreSaved('../file.json'));
});
test('daily backup retention keeps 14 days and preferences survive a restart',async t=>{
 let time=initialNow;const fixture=setup(t,{now:()=>time});
 for(let day=0;day<18;day++){time=new Date(initialNow.getTime()+day*86400000);fixture.store.writeBackup('daily');}
 assert.equal(fixture.store.listBackups().filter(item=>item.name.startsWith('daily-')).length,14);
 fixture.store.updatePreferences({reminders:{enabled:true,hour:10,premiereDays:3,episodeDays:1}});
 assert.equal(fixture.reopen().response().preferences.reminders.hour,10);
});
test('a refresh already in flight cannot undo a restore',async t=>{
 let release;const ready=new Promise(resolve=>{release=resolve;});
 const fixture=setup(t,{initialIds:[78665],now:()=>new Date(initialNow.getTime()+7*60*60*1000),tv:async path=>{await ready;return path.endsWith('/episodes')?[]:path.endsWith('/seasons')?[]:{...rawShow,id:78665};}});
 const refreshing=fixture.store.getShows(true);
 fixture.store.restoreBackup({version:2,followedIds:[],shows:[]});release();
 assert.equal((await refreshing).shows.length,0);assert.equal(fixture.store.response().shows.length,0);
});
