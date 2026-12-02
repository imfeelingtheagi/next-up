import { platformLabel, releaseIdentity, seriesTitleKey } from './india-premieres.mjs';

const sourcesWithSeriesIds = new Map([
  ['www.tvmaze.com', /^\/shows\/(\d+)(?:\/|$)/],
  ['ottweek.com', /^\/title\/tv\/(\d+)(?:-|\/|$)/],
]);

function seriesReferences(show) {
  const references = new Map();
  const links = [show.sourceUrl, ...(show.releaseSources ?? []).map(source => source.url)];
  for (const link of links) {
    if (!link) continue;
    const { hostname, pathname } = new URL(link);
    const id = sourcesWithSeriesIds.get(hostname)?.exec(pathname)?.[1];
    if (id) references.set(hostname, id);
  }
  return references;
}

function shareSeries(references, other) {
  return [...other].some(([site, id]) => references.get(site) === id);
}

function conflict(references, other) {
  return [...other].some(([site, id]) => references.has(site) && references.get(site) !== id);
}

export function buildPremiereCards(shows, followed, saved, feedback, region, today, cutoffs) {
  const tracked = [...followed, ...saved].map(show => ({ show, references: seriesReferences(show) }));
  const groups = new Map();
  for (const show of shows) {
    const key = JSON.stringify([seriesTitleKey(show), show.premiereDate, Boolean(show.returning)]);
    const references = seriesReferences(show);
    const edition = groups.get(key) ?? [];
    const group = edition.find(group =>
      (!group.season || !show.releaseSeason || group.season === show.releaseSeason) &&
      !conflict(group.references, references));
    if (group) {
      group.rows.push(show);
      group.season ||= show.releaseSeason;
      for (const [site, id] of references) group.references.set(site, id);
    } else {
      edition.push({ rows: [show], season: show.releaseSeason, references });
      groups.set(key, edition);
    }
  }

  const upcoming = [];
  const recent = [];
  for (const editions of groups.values()) {
    for (const { rows, season, references } of editions) {
      const scoped = rows.filter(show => region === 'all' || show.region === region);
      if (!scoped.length) continue;
      const associated = tracked.filter(({ show, references: other }) => (
        rows.some(row => row.id === show.id || row.announcementId === show.id) ||
        shareSeries(references, other) ||
        (!conflict(references, other) && rows.some(row => releaseIdentity(row) === releaseIdentity(show)))
      ));
      const aliases = new Set([
        ...rows.flatMap(row => [row.id, row.announcementId]),
        ...associated.map(({ show }) => show.id),
      ]);
      if ([...aliases].some(id => feedback[id]?.rating === 'hide')) continue;

      const representative = scoped[0];
      const availability = [...new Map(scoped.map(row => {
        const platform = platformLabel(row.platform);
        return [JSON.stringify([row.region, platform]), { region: row.region, platform }];
      })).values()].sort((a, b) => a.region.localeCompare(b.region) || a.platform.localeCompare(b.platform));
      const releaseSources = [...new Map(scoped.flatMap(row => row.releaseSources ?? [
        { name: row.source ?? 'TVmaze', url: row.sourceUrl },
      ]).map(source => [source.url, source])).values()];
      const card = {
        ...representative,
        id: associated[0]?.show.id ?? representative.id,
        releaseSeason: season,
        poster: scoped.find(row => row.poster)?.poster ?? null,
        summary: scoped.find(row => row.summary)?.summary ?? '',
        language: scoped.find(row => row.language)?.language,
        genres: scoped.find(row => row.genres.length)?.genres ?? [],
        availability,
        releaseSources,
      };

      if (scoped.some(show => show.premiereDate >= today[show.region])) {
        upcoming.push(card);
      } else if (scoped.some(show => show.premiereDate >= cutoffs[show.region])) {
        recent.push(card);
      }
    }
  }
  const byDate = (a, b) => a.premiereDate.localeCompare(b.premiereDate) || a.name.localeCompare(b.name);
  return { upcoming: upcoming.sort(byDate), recent: recent.sort((a, b) => byDate(b, a)) };
}
