import { getChatGPTUser } from '../../chatgpt-auth';
import { searchShows } from '../../lib/catalog';
export const dynamic='force-dynamic';
export async function GET(request:Request) {
  const headers={'Cache-Control':'private, no-store'};
  if (!await getChatGPTUser()) return Response.json({error:'Please sign in.'},{status:401,headers});
  const q=(new URL(request.url).searchParams.get('q') || '').trim();
  if (q.length<2 || q.length>100) return Response.json({results:[]},{headers});
  try { return Response.json({results:await searchShows(q)},{headers}); }
  catch (error) { console.error('TV schedule search failed:',error); return Response.json({error:'Search is unavailable right now. Please try again.'},{status:503,headers}); }
}
