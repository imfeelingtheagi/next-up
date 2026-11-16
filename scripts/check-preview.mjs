import assert from 'node:assert/strict';
const base='http://127.0.0.1:5173';
const headers={Cookie:'__sites_local_auth=1','Content-Type':'application/json'};
const request=(path,options={})=>fetch(base+path,{...options,headers:{...headers,...options.headers}});
const get=async()=>{const r=await request('/api/shows');const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data;};
const change=async(id,method)=>{const r=await request('/api/shows',{method,body:JSON.stringify({id})});assert.equal(r.status,200,await r.text());};
assert.equal((await fetch(base+'/api/shows')).status,401);
let list=await get();assert.equal(list.shows.length,5);
const originalIds=list.shows.map(s=>s.id);
assert.deepEqual([...originalIds].sort(),[38052,56778,78665,82227,84261]);
assert.ok(list.shows.find(s=>s.name==='Bad Monkey').episodes.some(e=>e.season===2&&e.date==='2026-12-02'));
assert.ok(list.shows.find(s=>s.name==='Silo').episodes.some(e=>e.season===4&&e.date==='2027-07-09'));
try {
 for(const id of originalIds)await change(id,'DELETE');
 assert.equal((await get()).shows.length,0,'An intentionally empty list must stay empty on reload');
} finally { for(const id of originalIds)await change(id,'POST'); }
assert.equal((await get()).shows.length,5);
assert.equal((await request('/api/shows',{method:'POST',body:'{"id":"bad"}'})).status,400);
assert.equal((await request('/api/shows',{method:'DELETE',headers:{Origin:'https://foreign.invalid'},body:JSON.stringify({id:originalIds[0]})})).status,403);
const search=await request('/api/search?q=Severance');const result=await search.json();assert.equal(search.status,200,JSON.stringify(result));
const extra=result.results.find(s=>s.name==='Severance');assert.ok(extra,'Search must return the exact show');
try {
 await change(extra.id,'POST');assert.equal((await get()).shows.length,6);
 await change(extra.id,'POST');assert.equal((await get()).shows.length,6,'Adding twice must not duplicate');
} finally { await change(extra.id,'DELETE'); }
assert.equal((await get()).shows.length,5);
const force=await request('/api/shows?refresh=1');const refreshed=await force.json();assert.equal(force.status,200);assert.equal(refreshed.refreshFailures,0,'Live refresh must succeed');
console.log('PASS: authentication, five starter shows, confirmed season dates, persistent empty list, search/add/remove, duplicate protection, input checks, CSRF protection, and live refresh.');
