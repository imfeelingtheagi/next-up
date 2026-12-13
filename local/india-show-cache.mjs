export function withIndiaReleases(show, releases, checkedAt, previous) {
  const episodes = show.episodes.filter(episode => !episode.announcementUrl);
  const known = new Set(episodes.filter(episode => episode.number === 1).map(episode => episode.season));
  const sourceDates = [
    ...(previous?.episodes ?? []).filter(episode => episode.announcementUrl),
    ...releases.map(release => ({
      id: -1_000_000 - release.releaseSeason, season: release.releaseSeason, number: 1,
      name: release.releaseSeason === 0 ? 'New season premiere' : 'Season ' + release.releaseSeason + ' premiere',
      date: release.premiereDate, premiereOnly: true, announcementUrl: release.sourceUrl,
    })),
  ];
  const announcements = new Map(sourceDates.map(episode => [episode.season, episode]));
  for (const episode of announcements.values()) {
    if (known.has(episode.season) || episodes.some(item => item.number === 1 && item.date === episode.date)) continue;
    episodes.push(episode);
  }
  return { ...show, checkedAt, episodes: episodes.sort((a, b) => a.date.localeCompare(b.date) || a.season - b.season) };
}

export function indiaShow(releases, previous, checkedAt) {
  const latest = [...releases].sort((a, b) => b.premiereDate.localeCompare(a.premiereDate))[0];
  if (!latest) return previous ? { ...previous, checkedAt } : null;
  const { id, name, summary, platform, genres, poster, language, sourceUrl } = latest;
  return withIndiaReleases({
    id, name, summary, platform, genres, poster, language, sourceUrl, backdrop: null, officialUrl: null,
    cast:latest.cast,directors:latest.directors,runtimeMinutes:latest.runtimeMinutes,
    status: 'To Be Determined', region: 'IN', episodes: [],
  }, releases, checkedAt, previous);
}
