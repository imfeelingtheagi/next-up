import { getChatGPTUser } from '../../chatgpt-auth';
import { getShows, addShow, removeShow } from '../../lib/catalog';
export const dynamic='force-dynamic';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(request:Request) {
  const user=await getChatGPTUser();
  if (!user) return json({error:'Please sign in to view your shows.'},401);
  try { return json(await getShows(user.userId,new URL(request.url).searchParams.get('refresh')==='1')); }
  catch { return json({error:'Your shows could not be loaded. Please try again.'},503); }
}
async function mutate(request:Request,remove:boolean) {
  const user=await getChatGPTUser();
  if (!user) return json({error:'Please sign in to change your shows.'},401);
  const origin=request.headers.get('origin');
  if (origin && origin!==new URL(request.url).origin) return json({error:'Invalid request origin.'},403);
  let id:unknown;
  try { id=(await request.json() as {id?:unknown}).id; } catch { return json({error:'Invalid request.'},400); }
  if (typeof id!=='number' || !Number.isSafeInteger(id) || id<1 || id>10000000) return json({error:'Invalid show.'},400);
  try { await (remove?removeShow(user.userId,id):addShow(user.userId,id)); return json({ok:true}); }
  catch { return json({error:remove?'Could not remove this show. Please try again.':'Could not add this show. Please try again.'},503); }
}
export const POST=(r:Request)=>mutate(r,false);
export const DELETE=(r:Request)=>mutate(r,true);
