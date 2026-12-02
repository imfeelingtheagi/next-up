import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { projectRoot, startServer } from './server.mjs';
const macBundle=join(projectRoot,'release','Next Up.app');
if(process.platform==='darwin'&&existsSync(macBundle)){const opened=spawnSync('/usr/bin/open',[macBundle],{stdio:'inherit'});process.exit(opened.status||0);}
const port=Number(process.env.NEXT_UP_PORT || 4317);
if(!Number.isInteger(port) || port<1 || port>65535) throw new Error('NEXT_UP_PORT must be between 1 and 65535.');
const url=`http://127.0.0.1:${port}`;
function openBrowser() {
  const args=process.platform==='darwin'?['open',[url]]:process.platform==='win32'?['cmd.exe',['/c','start','',url]]:['xdg-open',[url]];
  const child=spawn(...args,{stdio:'ignore',detached:true});
  child.on('error',()=>console.log(`Open ${url} in your browser.`));
  child.unref();
}
let running=false;
try { const r=await fetch(url+'/api/health',{signal:AbortSignal.timeout(1000)});running=(await r.json()).app==='next-up-local'; }catch{}
if(running) { console.log(`Your local tracker is already running: ${url}`);openBrowser(); }
else {
  if(!existsSync(join(projectRoot,'dist-local','index.html'))) {
    console.log('Preparing your local tracker…');
    const result=spawnSync(process.execPath,[join(projectRoot,'node_modules/vite/bin/vite.js'),'build','--config','vite.local.config.ts'],{cwd:projectRoot,stdio:'inherit'});
    if(result.status!==0)process.exit(result.status || 1);
  }
  try {
    const app=await startServer({port});
    console.log(`\nNext Up is running on this computer: ${app.url}\nYour show list is saved locally. Keep this window open while using the tracker.\nPress Control+C to stop.\n`);
    openBrowser();
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{app.close().then(()=>process.exit(0));});
  }catch(error){console.error(error.code==='EADDRINUSE'?`Port ${port} is being used by another app. Set NEXT_UP_PORT to a different port.`:error.message);process.exitCode=1;}
}
