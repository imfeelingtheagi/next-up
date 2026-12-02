import test from 'node:test';
import assert from 'node:assert/strict';
import{changesBetween,reminderPlan,calendarExport,cleanPreferences,validateBackup}from'./features.mjs';
const now=new Date('2026-11-18T00:00:00Z');
const make=(episodes=[])=>({id:1,name:'A show, with; punctuation',platform:'Apple TV',summary:'',genres:[],poster:null,backdrop:null,status:'Running',checkedAt:now.toISOString(),sourceUrl:'https://www.tvmaze.com/shows/1',officialUrl:null,episodes});
const episode=(date,number=1)=>({id:number,season:2,number,name:'Hello, world; again\nSecond line',date});
test('a moved premiere is one date change with old and new dates',()=>{
 const changes=changesBetween(make([episode('2026-12-01')]),make([episode('2026-12-08')]),now);
 assert.equal(changes.length,1);assert.equal(changes[0].kind,'date_changed');assert.equal(changes[0].oldDate,'2026-12-01');assert.equal(changes[0].newDate,'2026-12-08');
 assert.equal(changesBetween(make([episode('2026-12-01')]),make([episode('2026-12-01')]),now).length,0);
});
test('announced seasons and episode dates are distinguished; past episodes are ignored',()=>{
 const changes=changesBetween(make(),make([episode('2026-12-01'),episode('2026-12-08',2),episode('2025-01-01',3)]),now);
 assert.deepEqual(changes.map(e=>e.kind),['season_announced','episode_added']);
});
test('reminders honor opt-in, per-show choices, lead days and the local hour',()=>{
 const show=make([episode('2026-12-01'),episode('2026-12-08',2)]);
 assert.deepEqual(reminderPlan([show],cleanPreferences(),now),[]);
 const prefs=cleanPreferences({reminders:{enabled:true,premiereDays:7,episodeDays:0,hour:9},showReminders:{1:{premieres:true,episodes:false}}});
 const plan=reminderPlan([show],prefs,now);assert.equal(plan.length,1);
 const fire=new Date(plan[0].fireAt);assert.equal(fire.getDate(),24);assert.equal(fire.getMonth(),10);assert.equal(fire.getHours(),9);assert.ok(plan[0].body.includes('US release date'));
 assert.equal(reminderPlan([show],prefs,new Date('2026-12-20T00:00:00Z')).length,0);
});
test('calendar export is all-day, escapes text and keeps stable identities after a date change',()=>{
 const first=calendarExport([make([episode('2026-12-01')])],{now});const moved=calendarExport([make([episode('2026-12-02')])],{now});
 assert.ok(first.includes('DTSTART;VALUE=DATE:20261201\r\n'));assert.ok(first.includes('DTEND;VALUE=DATE:20261202\r\n'));
 assert.ok(first.includes('A show\\, with\\; punctuation'));assert.ok(first.includes('again\\nSecond line'));
 assert.equal(first.match(/UID:[^\r]+/)[0],moved.match(/UID:[^\r]+/)[0]);
 for(const line of calendarExport([{...make([episode('2026-12-01')]),name:'日本語'.repeat(80)}],{now}).split('\r\n'))assert.ok(Buffer.byteLength(line)<=75);
});
test('calendar export can select one show and skips past dates',()=>{
 const ics=calendarExport([make([episode('2025-01-01')]),{...make([episode('2026-12-01')]),id:2}],{now,onlyShow:1});assert.equal(ics.includes('BEGIN:VEVENT'),false);
});
test('renewal and cancellation corrections require an HTTPS source',()=>{
 assert.throws(()=>cleanPreferences({showOverrides:{1:{status:'cancelled',sourceUrl:''}}}),/source/);
 assert.equal(cleanPreferences({showOverrides:{1:{status:'renewed',sourceUrl:'https://example.com/announcement'}}}).showOverrides[1].status,'renewed');
 assert.throws(()=>cleanPreferences({reminders:{hour:25}}));
});
test('backup validation rejects incomplete, malformed, and unsafe data before restore',()=>{
 const backup={version:2,followedIds:[1],shows:[make([episode('2026-12-01')])]};assert.equal(validateBackup(backup).shows.length,1);
 assert.throws(()=>validateBackup({...backup,shows:[]}));assert.throws(()=>validateBackup({...backup,shows:[{...make(),poster:'file:///private/data'}]}));
 assert.throws(()=>validateBackup({...backup,shows:[make([episode('2026-02-30')])]}));
 assert.equal(validateBackup({version:1,followedIds:[],shows:[]}).followedIds.length,0);
});
