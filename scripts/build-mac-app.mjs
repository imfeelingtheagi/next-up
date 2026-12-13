import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=process.cwd(),cache=path.join(root,'.desktop-cache');
const distribution=process.argv[2]==='--distribution';
const release=distribution?path.resolve(process.argv[3]):path.join(root,'release');
const run=(command,args)=>execFileSync(command,args,{cwd:root,stdio:'inherit'});
await fs.mkdir(cache,{recursive:true});await fs.mkdir(release,{recursive:true});
run(process.execPath,['node_modules/vite/bin/vite.js','build','--config','vite.local.config.ts']);
const {version:appVersion}=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const metaPath=path.join(cache,'node-version.json');
if(!existsSync(metaPath)){
 const response=await fetch('https://nodejs.org/dist/index.json');if(!response.ok)throw new Error('Could not check Node releases.');
 const versions=await response.json();const version=versions.find(v=>v.lts&&v.files.includes('osx-arm64-tar')).version;
 const archive=`node-${version}-darwin-arm64.tar.gz`;const runtime=await fetch(`https://nodejs.org/dist/${version}/${archive}`);if(!runtime.ok)throw new Error('Could not download the standalone runtime.');
 await fs.writeFile(path.join(cache,archive),new Uint8Array(await runtime.arrayBuffer()));await fs.writeFile(metaPath,JSON.stringify({version,archive}));
}
const meta=JSON.parse(await fs.readFile(metaPath,'utf8'));
const checksumPath=path.join(cache,meta.archive+'.sha256');
if(!existsSync(checksumPath)){const sums=await(await fetch(`https://nodejs.org/dist/${meta.version}/SHASUMS256.txt`)).text();const line=sums.split('\n').find(line=>line.trim().endsWith(' '+meta.archive));if(!line)throw new Error('Runtime checksum not found.');await fs.writeFile(checksumPath,line.split(/\s+/)[0]);}
const actual=createHash('sha256').update(await fs.readFile(path.join(cache,meta.archive))).digest('hex');if(actual!==(await fs.readFile(checksumPath,'utf8')).trim())throw new Error('Runtime checksum mismatch.');
const nodeRoot=path.join(cache,`node-${meta.version}-darwin-arm64`);
if(!existsSync(nodeRoot))run('/usr/bin/tar',['-xzf',path.join(cache,meta.archive),'-C',cache]);
const bundle=path.join(release,'Next Up.app'),contents=path.join(bundle,'Contents'),resources=path.join(contents,'Resources');
await fs.mkdir(path.join(contents,'MacOS'),{recursive:true});await fs.mkdir(resources,{recursive:true});
run('/usr/bin/xcrun',['swiftc','-parse-as-library','-swift-version','5','-O','-module-cache-path',path.join(cache,'swift-module-cache'),'-target','arm64-apple-macos13.0','-framework','Cocoa','-framework','WebKit','-framework','UserNotifications','-framework','ServiceManagement','-framework','UniformTypeIdentifiers','-framework','CoreSpotlight','desktop/Integrations.swift','desktop/NextUp.swift','-o',path.join(contents,'MacOS','NextUp')]);
const iconset=path.join(cache,'AppIcon.iconset');await fs.mkdir(iconset,{recursive:true});
run('/usr/bin/xcrun',['swiftc','-module-cache-path',path.join(cache,'swift-module-cache'),'desktop/Icon.swift','-o',path.join(cache,'make-icon')]);run(path.join(cache,'make-icon'),[iconset]);run('/usr/bin/iconutil',['-c','icns',iconset,'-o',path.join(resources,'AppIcon.icns')]);
await fs.copyFile(path.join(nodeRoot,'bin','node'),path.join(resources,'node'));await fs.chmod(path.join(resources,'node'),0o755);await fs.copyFile(path.join(nodeRoot,'LICENSE'),path.join(resources,'Node-LICENSE.txt'));
const app=path.join(resources,'app');await fs.rm(app,{recursive:true,force:true});await fs.mkdir(path.join(app,'local'),{recursive:true});await fs.mkdir(path.join(app,'app','data'),{recursive:true});
for(const file of await fs.readdir(path.join(root,'local')))if(file.endsWith('.mjs')&&!file.endsWith('.test.mjs'))await fs.copyFile(path.join(root,'local',file),path.join(app,'local',file));
await fs.cp(path.join(root,'dist-local'),path.join(app,'dist-local'),{recursive:true});await fs.copyFile(path.join(root,'app','data','starter-shows.json'),path.join(app,'app','data','starter-shows.json'));
const configPath=path.join(resources,'config.json');
if(distribution)await fs.rm(configPath,{force:true});
else await fs.writeFile(configPath,JSON.stringify({legacyDatabasePath:path.join(root,'.local-data','next-up.sqlite')}));
await fs.writeFile(path.join(contents,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleName</key><string>Next Up</string><key>CFBundleDisplayName</key><string>Next Up</string><key>CFBundleIdentifier</key><string>dev.nextup.local</string><key>CFBundleExecutable</key><string>NextUp</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>${appVersion}</string><key>CFBundleVersion</key><string>10</string><key>CFBundleIconFile</key><string>AppIcon</string><key>LSMinimumSystemVersion</key><string>13.5</string><key>NSHighResolutionCapable</key><true/><key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/><key>NSAllowsLocalNetworking</key><true/></dict><key>NSUserNotificationAlertStyle</key><string>alert</string></dict></plist>`);
const identity=process.env.NEXT_UP_SIGN_IDENTITY || '-';
const profile=process.env.NEXT_UP_NOTARY_PROFILE;
if(profile&&identity==='-')throw Error('A Developer ID Application identity is required for notarization.');
const flags=identity==='-'?[]:['--timestamp','--options','runtime'];
run('/usr/bin/codesign',['--force','--sign',identity,...flags,...(identity==='-'?[]:['--entitlements','desktop/node.entitlements']),path.join(resources,'node')]);
run('/usr/bin/codesign',['--force','--sign',identity,...flags,bundle]);
run('/usr/bin/codesign',['--verify','--deep','--strict',bundle]);
if(profile&&distribution){
  const archive=path.join(cache,'Next-Up-notarization.zip');
  run('/usr/bin/ditto',['-c','-k','--keepParent',bundle,archive]);
  run('/usr/bin/xcrun',['notarytool','submit',archive,'--keychain-profile',profile,'--wait']);
  run('/usr/bin/xcrun',['stapler','staple',bundle]);
  run('/usr/bin/xcrun',['stapler','validate',bundle]);
}
console.log(`Built self-contained Mac app: ${bundle}`);
