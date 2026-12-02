import test from'node:test';import assert from'node:assert/strict';import{mkdtempSync,writeFileSync,rmSync}from'node:fs';import{join}from'node:path';import{tmpdir}from'node:os';import{startServer}from'./server.mjs';import{createStore}from'./store.mjs';import{seed}from'./catalog.mjs';
test('live calendar follows changes, supports conditional refresh, and preserves its URL after restart and restore',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'next-up-feed-'));writeFileSync(join(dir,'index.html'),'Local');const path=join(dir,'app.sqlite');
 let store=createStore({databasePath:path,initialIds:[78665,56778],now:()=>new Date(seed.capturedAt)});let app=await startServer({port:0,calendarPort:0,store,webRoot:dir});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
 const info=await(await fetch(app.url+'/api/subscription')).json();assert.equal(info.available,true);assert.ok(info.webcalUrl.startsWith('webcal://127.0.0.1:'));
 const response=await fetch(info.url);assert.equal(response.status,200);const body=await response.text();assert.ok(body.includes('BEGIN:VCALENDAR'));assert.ok(body.includes('Dexter: Resurrection'));assert.ok(body.includes('Bad Monkey'));assert.ok(body.includes('REFRESH-INTERVAL;VALUE=DURATION:PT1H'));
 const etag=response.headers.get('etag');assert.equal((await fetch(info.url,{headers:{'If-None-Match':etag}})).status,304);
 const wrong=new URL(info.url);wrong.searchParams.set('key','0'.repeat(64));assert.equal((await fetch(wrong)).status,403);wrong.searchParams.set('key','é'.repeat(64));assert.equal((await fetch(wrong)).status,403);
 assert.equal((await fetch(info.url,{method:'POST'})).status,405);
 const subset=await(await fetch(app.url+'/api/subscription?show=56778')).json();const one=await(await fetch(subset.url)).text();assert.ok(one.includes('Bad Monkey'));assert.ok(!one.includes('Dexter: Resurrection'));
 store.removeShow(56778);const changed=await fetch(info.url,{headers:{'If-None-Match':etag}});assert.equal(changed.status,200);assert.ok(!(await changed.text()).includes('Bad Monkey'));
 const originalToken=store.calendarToken();store.restoreBackup({version:2,followedIds:[],shows:[]});assert.equal(store.calendarToken(),originalToken);
 const fixedPort=new URL(info.url).port;await app.close();store=createStore({databasePath:path,now:()=>new Date(seed.capturedAt)});app=await startServer({port:0,calendarPort:Number(fixedPort),store,webRoot:dir});const reopened=await(await fetch(app.url+'/api/subscription')).json();assert.equal(reopened.url,info.url);assert.equal((await fetch(reopened.url)).status,200);
});
