import { env } from 'cloudflare:workers';
export const dynamic = 'force-dynamic';
// This read-only probe relies on the private Site access boundary and exposes no user records.
export async function GET() {
  try {
    if (!env.DB) throw new Error('Database unavailable');
    await env.DB.prepare('SELECT 1 FROM viewers LIMIT 1').first();
    const response=await fetch('https://api.tvmaze.com/shows/82227',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('Provider unavailable');
    const show=await response.json() as {id:number};
    return Response.json({ok:show.id===82227,database:'ready',scheduleProvider:'TVmaze'},{headers:{'Cache-Control':'no-store'}});
  } catch (error) { console.error('Release tracker health check:',error); return Response.json({ok:false},{status:503,headers:{'Cache-Control':'no-store'}}); }
}
