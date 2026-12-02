import{createServer}from'node:http';
import{createHash,timingSafeEqual}from'node:crypto';
export async function startCalendarFeed({port,token,calendar,refresh}){
 const server=createServer((request,response)=>{
  const address=server.address();const host=request.headers.host;
  const deny=(status)=>{response.writeHead(status,{'Content-Type':'text/plain','Cache-Control':'no-store'});response.end('Calendar unavailable.');};
  if(![`127.0.0.1:${address.port}`,`localhost:${address.port}`].includes(host))return deny(403);
  if(!['GET','HEAD'].includes(request.method))return deny(405);
  let url;try{url=new URL(request.url,`http://${host}`);}catch{return deny(400);}
  const provided=url.searchParams.get('key')||'';
  if(url.pathname!=='/calendar.ics'||!/^[a-f0-9]{64}$/.test(provided)||!timingSafeEqual(Buffer.from(provided),Buffer.from(token)))return deny(403);
  const onlyShow=url.searchParams.has('show')?Number(url.searchParams.get('show')):null;
  if(onlyShow!==null&&(!Number.isSafeInteger(onlyShow)||onlyShow<1||onlyShow>10000000))return deny(400);
  try{
   refresh();const content=calendar(onlyShow,90);
   const hash=createHash('sha256').update(content.replace(/DTSTAMP:[^\r]*\r\n/g,'')).digest('hex');const etag=`W/"${hash}"`;
   const headers={'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'private, max-age=0, must-revalidate','ETag':etag,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
   if(request.headers['if-none-match']===etag){response.writeHead(304,headers);return response.end();}
   response.writeHead(200,{...headers,'Content-Length':Buffer.byteLength(content)});response.end(request.method==='HEAD'?undefined:content);
  }catch{deny(503);}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 const base=`http://127.0.0.1:${server.address().port}/calendar.ics?key=${token}`;
 return {url:base,webcalUrl:base.replace('http:','webcal:'),close:()=>new Promise(resolve=>server.close(resolve))};
}
