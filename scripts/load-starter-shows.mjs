import fs from 'node:fs/promises';
const ids = [78665, 56778, 38052, 84261, 82227];
const shows = [];
await fs.mkdir('public/posters', { recursive: true });
await fs.mkdir('app/data', { recursive: true });
for (const id of ids) {
  const base = `https://api.tvmaze.com/shows/${id}`;
  const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}: ${url}`); return r.json(); };
  const [show, episodes, seasons, images] = await Promise.all([get(base), get(base+'/episodes'), get(base+'/seasons'), get(base+'/images')]);
  const poster = show.image?.original;
  if (poster) await fs.writeFile(`public/posters/${id}.jpg`, new Uint8Array(await (await fetch(poster)).arrayBuffer()));
  const backdrop = images.find(i => i.type === 'background')?.resolutions?.original?.url;
  if (backdrop) await fs.writeFile(`public/posters/${id}-backdrop.jpg`, new Uint8Array(await (await fetch(backdrop)).arrayBuffer()));
  const item = { ...show, _embedded: { episodes, seasons }, localPoster: poster ? `/posters/${id}.jpg` : null, localBackdrop: backdrop ? `/posters/${id}-backdrop.jpg` : null };
  shows.push(item);
  console.log(JSON.stringify({id, name:show.name, seasons:seasons.map(s=>({number:s.number,premiereDate:s.premiereDate,endDate:s.endDate})), upcoming:episodes.filter(e=>e.airdate>='2026-11-16').map(e=>({season:e.season,number:e.number,date:e.airdate,name:e.name})),backdrop:!!backdrop}));
}
await fs.writeFile('app/data/starter-shows.json', JSON.stringify(shows, null, 2)+'\n');
