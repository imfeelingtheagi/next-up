import { validId } from './media.mjs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { DatabaseSync, backup } from 'node:sqlite';
import { resolve, sep, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import {startCalendarFeed} from './calendar-feed.mjs';
import { createStore, TrackerError } from './store.mjs';
export const projectRoot = fileURLToPath(new URL('../',import.meta.url));
const appDatabase=join(homedir(),'Library','Application Support','Next Up','next-up.sqlite');
export const defaultDatabasePath=existsSync(appDatabase)?appDatabase:join(projectRoot,'.local-data','next-up.sqlite');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.woff2':'font/woff2','.ico':'image/x-icon'};
const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://static.tvmaze.com https://image.tmdb.org; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";
async function bodyJSON(request) {
  let body='';
  for await (const chunk of request) { body+=chunk; if(Buffer.byteLength(body)>12*1024*1024) throw new TrackerError('Request too large.',413); }
  try { return JSON.parse(body); } catch { throw new TrackerError('Invalid request.',400); }
}
export async function startServer({port=4317,store,databasePath=defaultDatabasePath,webRoot=join(projectRoot,'dist-local'),calendarPort,onReady}={}) {
  if(!existsSync(join(webRoot,'index.html'))) throw new Error('Build the local app first with npm run build.');
  const data=store || createStore({databasePath});
  let nativeReady=false;
  let activeRefresh=null;let lastAttempt=0;let lastFailures=0;
  const refresh=(force=false)=>{if(!activeRefresh){lastAttempt=Date.now();activeRefresh=data.getShows(force).then(result=>{lastFailures=result.refreshFailures;return result;}).finally(()=>{activeRefresh=null;});}return activeRefresh;};
  let feed=null;let feedError=null;
  if(calendarPort!==undefined){try{feed=await startCalendarFeed({port:calendarPort,token:data.calendarToken(),calendar:data.calendar,refresh:()=>{if(data.needsRefresh()&&Date.now()-lastAttempt>60000)refresh().catch(()=>{});}});}catch(error){feedError='The local calendar port is in use. Quit other copies of Next Up and reopen the app.';}}
  const background=setInterval(()=>{refresh().catch(error=>console.error('Background refresh failed:',error.message));},30*60*1000);background.unref();
  const server=createServer(async(request,response)=>{
    const send=(value,status=200,extra={})=>{response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra});response.end(JSON.stringify(value));};
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Content-Security-Policy',csp);
    try {
      const address=server.address();
      const host=request.headers.host;
      const allowedHosts=[`127.0.0.1:${address.port}`,`localhost:${address.port}`];
      if(!allowedHosts.includes(host)) return send({error:'This app is only available on this computer.'},403);
      const origin=request.headers.origin;
      if((origin && !allowedHosts.some(value=>origin===`http://${value}`)) || request.headers['sec-fetch-site']==='cross-site') return send({error:'Cross-origin access is not allowed.'},403);
      const url=new URL(request.url,`http://${host}`);
      if(['POST','PUT','PATCH','DELETE'].includes(request.method)&&!request.headers['content-type']?.toLowerCase().startsWith('application/json'))return send({error:'Send a JSON request.'},415);
      if(url.pathname==='/api/native-ready'&&request.method==='POST'){const value=await bodyJSON(request);nativeReady=typeof value?.notifications==='string'&&typeof value?.loginEnabled==='boolean';return send({ok:nativeReady});}
      if(url.pathname==='/api/subscription'&&request.method==='GET'){const id=url.searchParams.has('show')?Number(url.searchParams.get('show')):null;if(id!==null&&!validId(id))return send({error:'Invalid show.'},400);const suffix=id?'&show='+id:'';return send({available:Boolean(feed),url:feed?feed.url+suffix:null,webcalUrl:feed?feed.webcalUrl+suffix:null,error:feedError});}
      if(url.pathname==='/api/desktop-state'&&request.method==='GET')return send(data.desktopState());
      if(url.pathname==='/api/preferences'&&request.method==='POST')return send({preferences:data.updatePreferences(await bodyJSON(request))});
      if(url.pathname==='/api/activity/read'&&request.method==='POST'){data.markActivityRead();return send({ok:true});}
      if(url.pathname==='/api/backups'&&request.method==='GET')return send({backups:data.listBackups()});
      if(url.pathname==='/api/backups'&&request.method==='POST'){data.writeBackup('manual');return send({backups:data.listBackups()});}
      if(url.pathname==='/api/restore'&&request.method==='POST'){const input=await bodyJSON(request);return send(input?.backupName?data.restoreSaved(input.backupName):data.restoreBackup(input));}
      if(url.pathname==='/api/calendar'&&request.method==='GET'){const id=url.searchParams.has('show')?Number(url.searchParams.get('show')):null;if(id!==null&&!validId(id))return send({error:'Invalid show.'},400);response.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="next-up-releases.ics"','Cache-Control':'no-store'});return response.end(data.calendar(id));}
      if(url.pathname==='/api/health') return send({ok:true,app:'next-up-local',storage:'sqlite',nativeReady});
      if(url.pathname==='/api/backup' && request.method==='GET') return send(data.exportBackup(),200,{'Content-Disposition':'attachment; filename="next-up-backup.json"'});
      if(url.pathname==='/api/shows') {
        if(request.method==='GET') {
          if(url.searchParams.get('refresh')==='1')return send(await refresh(true));
          if(data.needsRefresh()&&Date.now()-lastAttempt>60000)refresh().catch(error=>console.error('Schedule refresh failed:',error.message));
          return send({...data.response(lastFailures),backgroundRefreshing:Boolean(activeRefresh || data.movieSyncing())});
        }
        if(request.method==='POST' || request.method==='DELETE') {
          if(!request.headers['content-type']?.toLowerCase().startsWith('application/json')) return send({error:'Send a JSON request.'},415);
          const input=await bodyJSON(request);
          if(!validId(input?.id)) return send({error:'Invalid show.'},400);
          if(request.method==='POST') await data.addShow(input.id); else data.removeShow(input.id);
          return send({ok:true});
        }
        return send({error:'Method not allowed.'},405,{Allow:'GET, POST, DELETE'});
      }
      if (url.pathname === '/api/watch' && request.method === 'POST') {
        const input = await bodyJSON(request);
        if (!validId(input?.id)) return send({error:'Invalid show.'}, 400);
        const { action, episode, season, watched } = input;
        if (!['save-later','remove-later','start','caught-up','episode','through','season','movie'].includes(action)
          || (['episode','through'].includes(action) && (typeof episode !== 'string' || !/^[1-9]\d*:[1-9]\d*$/.test(episode)))
          || (['episode','movie'].includes(action) && typeof watched !== 'boolean')
          || (action === 'season' && (!Number.isSafeInteger(season) || season < 1
            || (watched !== undefined && typeof watched !== 'boolean')))) {
          return send({error:'Invalid watch progress request.'}, 400);
        }
        return send(await data.updateWatch(input));
      }
      if (url.pathname === '/api/recommendations' && request.method === 'GET') {
        const focusId = url.searchParams.has('show') ? Number(url.searchParams.get('show')) : null;
        if (focusId !== null && !validId(focusId)) return send({error:'Invalid show.'}, 400);
        const region = url.searchParams.get('region') ?? '';
        if (!['', 'all', 'US', 'IN'].includes(region)) return send({error:'Invalid premiere region.'}, 400);
        const media = url.searchParams.get('media') ?? 'all';
        if (!['all', 'tv', 'movie'].includes(media)) return send({error:'Invalid format.'}, 400);
        return send(data.getRecommendations(focusId, url.searchParams.get('retry') === '1', region, media,url.searchParams.get('mood')||''));
      }
      if (url.pathname === '/api/recommendations/feedback' && request.method === 'POST') {
        const input = await bodyJSON(request);
        if (!validId(input?.id) || !['more', 'hide', null].includes(input.rating)) {
          return send({error:'Invalid recommendation feedback.'}, 400);
        }
        data.saveRecommendationFeedback(input.id, input.rating);
        return send({ok:true});
      }
      if(url.pathname==='/api/search' && request.method==='GET') {
        const query=(url.searchParams.get('q') || '').trim();
        if (query.length < 2 || query.length > 100) return send({results:[]});
        if (url.searchParams.get('media') === 'movie') return send(await data.searchMovies(query));
        return send({results:await data.searchShows(query)});
      }
      if(url.pathname.startsWith('/api/')) return send({error:'Not found.'},404);
      if(request.method!=='GET' && request.method!=='HEAD') return send({error:'Method not allowed.'},405);
      const path=resolve(webRoot,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
      if(!path.startsWith(webRoot+sep)) return send({error:'Not found.'},404);
      const info=await stat(path).catch(()=>null);
      if(!info?.isFile()) return send({error:'Not found.'},404);
      const content=await readFile(path);
      response.writeHead(200,{'Content-Type':mime[extname(path)] || 'application/octet-stream','Content-Length':content.length,'Cache-Control':url.pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache'});
      response.end(request.method==='HEAD'?undefined:content);
    } catch(error) {
      if(error instanceof TrackerError) return send({error:error.message},error.status);
      const message=request.url?.startsWith('/api/search')?'Search is unavailable right now. Check your internet connection and try again.':'Could not complete the request. Please try again.';
      return send({error:message},503);
    }
  });
  try { await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);}); }
  catch(error) { clearInterval(background);if(feed)await feed.close();data.close(); throw error; }
  const actualPort=server.address().port;
  const url=`http://127.0.0.1:${actualPort}`;
  onReady?.(url);
  return {server,url,close:async()=>{clearInterval(background);if(feed)await feed.close();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));data.close();}};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.NEXT_UP_PORT ?? 4317);
  if(!Number.isInteger(port) || port<(process.env.NEXT_UP_DESKTOP==='1'?0:1) || port>65535) throw new Error('NEXT_UP_PORT must be between 1 and 65535.');
  try {
    const dataDir=process.env.NEXT_UP_DATA_DIR;
    const databasePath=dataDir?join(dataDir,'next-up.sqlite'):defaultDatabasePath;
    if(dataDir)mkdirSync(dataDir,{recursive:true,mode:0o700});
    const legacy=process.env.NEXT_UP_IMPORT_DB;
    if(legacy&&existsSync(legacy)&&!existsSync(databasePath)){const source=new DatabaseSync(legacy,{readOnly:true});try{await backup(source,databasePath);}finally{source.close();}}
    const app=await startServer({port,databasePath,calendarPort:process.env.NEXT_UP_DESKTOP==='1'?43817:undefined});
    if(process.env.NEXT_UP_DESKTOP==='1')console.log(JSON.stringify({event:'ready',url:app.url}));
    console.log(`Next Up is running locally: ${app.url}\nYour list is saved in ${databasePath}\nPress Control+C to stop.`);
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{app.close().then(()=>process.exit(0));});
  }catch(error){console.error(error.code==='EADDRINUSE'?`Port ${port} is in use. Open the running tracker or set NEXT_UP_PORT to another port.`:error.message);process.exitCode=1;}
}
