import test from 'node:test';
import assert from 'node:assert/strict';
import { showState, nextEpisode, daysAway, usToday } from '../app/lib/dates.ts';
const makeShow=(episodes,status='Running')=>({id:1,name:'Example',platform:'Apple TV',genres:[],poster:null,backdrop:null,sourceUrl:'https://www.tvmaze.com',officialUrl:null,summary:'',checkedAt:'2026-11-16T00:00:00Z',episodes,status});
test('completed season switches to Coming soon when the next season has a date',()=>{
 const show=makeShow([{id:1,season:1,number:10,name:'Finale',date:'2026-10-01'},{id:2,season:2,number:1,name:'Premiere',date:'2026-12-02'}]);
 assert.deepEqual(showState(show,'2026-11-16'),{label:'Coming soon',kind:'soon'});
 assert.equal(nextEpisode(show,'2026-11-16').season,2);
 assert.equal(daysAway('2026-12-02','2026-11-16'),16);
});
test('no invented date between seasons',()=>assert.deepEqual(showState(makeShow([{id:1,season:1,number:10,name:'Finale',date:'2026-10-01'}]),'2026-11-16'),{label:'Return date unannounced',kind:'waiting'}));
test('announced episodes remain upcoming even when the provider marks a limited series Ended',()=>assert.equal(showState(makeShow([{id:1,season:1,number:3,name:'Third',date:'2026-11-20'}],'Ended'),'2026-11-16').kind,'live'));
test('season-only premiere announcements are treated as Coming soon',()=>assert.equal(showState(makeShow([{id:-1,season:4,number:1,name:'Season 4 premiere',date:'2027-07-09',premiereOnly:true}]),'2026-11-16').kind,'soon'));
test('today follows US Eastern rather than the device timezone',()=>assert.equal(usToday(new Date('2026-11-17T02:00:00Z')),'2026-11-16'));
test('countdowns count calendar days across daylight saving changes',()=>assert.equal(daysAway('2026-11-03','2026-10-31'),3));
