# Next Up — TV and movie tracker for Mac

Track **U.S. and Indian TV schedules** and **movie streaming dates in India**. Your library, settings, activity history, and backups stay on your Mac. No ChatGPT sign-in, OpenAI API key, domain, or hosting account is needed.

## Run the new desktop build

Download [Next Up v3.0 for Apple Silicon](https://github.com/imfeelingtheagi/next-up/releases/tag/v3.0) for Mac app version 3.0.0. Open the DMG and drag **Next Up** into **Applications**. If building from source, install Node.js 22.13+ and the Xcode command line tools, then run these commands in the project folder.

```sh
npm ci
npm run desktop:build
npm start
```

Quit Next Up with **⌘Q** before launching a different build. The app starts a private local server, opens a desktop window and keeps your existing SQLite library. There is no iCloud sync. The Mac app can refresh in the background while its menu-bar icon is present.

### Personal guide

- **⌘K** searches your library, TV listings, and Indian movies. Use **⌘1** through **⌘8** to navigate in sidebar order, **⌘R** to refresh and **⌘,** to open Settings. Right-click a tracked poster on Home or My library, or press **Shift F10** while it has focus.
- **Home** prioritizes unfinished titles, new arrivals and upcoming dates. Empty rows disappear. The checkmark on a poster marks the next episode or movie watched. Open the title to check off whole seasons. A season checkmark covers released episodes only. The next episode still returns to your queue.
- **Watchlist** and **My library** can filter by personal status. On hold and Dropped hide titles from the active queue and pause reminders. Choose Auto to resume deriving status from progress. Checking off progress also resumes automatic status.
- **History** groups watch marks by day. Select a year or month, or choose Wrapped. Runtime totals count titles with known runtimes. A season is counted as complete when its known episodes are marked and a finale or order is available. Earlier checkmarks have no timestamp and stay under All time. Removing a tracked title keeps its history.
- In **Settings**, choose a theme, layout, text size, contrast and motion. Select subscriptions to reveal **My services only**. The filter uses listed providers and can include rentals. A title’s watch button opens its official page when available, or searches for it. Save a direct HTTPS watch link in its details to override that choice.
- **Discover** uses local ranking. Loved and Liked increase a title’s influence by 2× and 1.4×. Disliked and Dropped exclude it as a source for general suggestions. Filter by mood, completed series, movies under 120 minutes or highly rated titles (8/10 or 85% when scores are available). Follow credited people in a title or add their names under Settings. Names are matched locally against available credits. TVmaze premiere credits are fetched in batches when people are followed.
- **Settings → Alert types** lets you choose date changes, subscriptions, full seasons, status changes, expiring titles, people and a Monday digest. Enable Mac notifications in Release reminders. The digest covers the next Monday through Sunday at your selected reminder hour. Use title details to request full-season alerts. Those need a complete episode list plus a season end date or an episode count. No return date or cancellation is inferred from a gap in the schedule.
- Movie details separate theatrical dates, paid rentals and subscription access. Pick first digital release, subscription only, or both. An OTT listing alone does not establish subscription access. You can add or clear confirmed dates including a last day to watch. Leaving alerts depend on an explicit end date. The live calendar and export share dated milestones. Seeing a streaming offer today never creates a release date.
- **Settings → On this Mac** offers an optional floating desktop release panel, local Spotlight indexing and daily GitHub update checks. Disable Spotlight to remove Next Up’s indexed titles. The desktop panel runs while Next Up runs. Update checks compare the app bundle version in GitHub release notes. You approve the download and the app checks its SHA-256 before opening the installer. Finish installation in Finder.

The app checks public TVmaze, OTTweek and OTT Friday listings, selected service announcements and JustWatch India movie pages. TV and movie searches send the query to their respective sources. Tracked films can trigger title-specific JustWatch lookups. Posters and service marks load from TVmaze or TMDB. Local history and ratings stay on the Mac. Availability and credits vary by title and region.

## Install a published Mac app

Next Up supports Apple Silicon Macs running macOS 13.5 or later. Download **Next-Up-macOS-arm64.dmg** from [GitHub Releases](https://github.com/imfeelingtheagi/next-up/releases/latest), open it, and drag **Next Up** into **Applications**. Then open **Next Up** from Applications.

The download is ad hoc signed and unnotarized. macOS may ask for approval on the first launch. [Apple’s guidance on opening apps safely](https://support.apple.com/en-us/102445) explains the approval step.

If you installed a local build in your user Applications folder, you can also open it here:

```text
~/Applications/Next Up.app
```

1. Open Finder and press **Command + Shift + G**.
2. Enter `~/Applications` and press Return.
3. Double-click **Next Up**.
4. Keep it in your Dock if you want a quick shortcut.

**No Terminal window or separate Node.js installation is needed to use the packaged app.**

Running the local build command also creates `release/Next Up.app` inside this project. Both copies use the same saved data. Opening another copy brings the running app forward.

### Close the window or quit

- Closing the window keeps Next Up running in the **menu bar**, so it can refresh schedules and serve your calendar subscription.
- Click its menu-bar icon and choose **Open Next Up** to return.
- Choose **Quit Next Up**, or press **Command + Q**, to stop the app and its local service.
- macOS may still deliver notifications that were already scheduled before you quit. Turn reminders off in Settings if you want to cancel pending release reminders.

### Open automatically at login

In Next Up, open **Settings** and switch on **Open at login**. If macOS requests approval, allow Next Up in **System Settings → General → Login Items**.

This option is off initially. Opening the app manually always works independently of login startup.

## Add, remove, and browse titles

| Task | How |
| --- | --- |
| Add a show | Choose **Search or add → TV shows**, search for the title, then click **Add**. |
| Track a movie | Choose **Search or add → Movies · India OTT**, search for the film, check the year, then click **Add**. |
| Remove a title | Use the trash icon on its card or the remove button in its details. |
| Undo a removal | Click **Undo** in the notification before it disappears. |
| See upcoming releases | Open **Home** or **Calendar**. |
| View one title’s release dates | Click its poster or title. |
| Narrow the list | Use the format, release window, status and service filters. |
| Check updates manually | Click the refresh icon at the top of the window. |
| See announcements and moved dates | Open **Updates**. Each change includes its source. |

Your existing list is migrated automatically on the app's first launch. The original database is retained as a migration source and is not overwritten by installation.

## Track movie streaming dates in India

In **Search or add → Movies · India OTT**, try **Vibe** or **Ramayana**. Select **Add** to follow the movie and include its known OTT date in your calendar. Use **Save for Later** to keep it off the calendar until you select **Track movie**.

- **Waiting for OTT** in Watchlist includes upcoming movies and films without a known date. Next Up checks OTTweek’s India calendar while the app runs. A cinema date or production year never creates an OTT event.
- **Movies to watch** lists released films until you choose **Mark watched**. You can also mark a movie you’ve already seen in theaters. Use **Watched movies → Mark unwatched** to undo it.
- **Updates** records new dates, moved dates and changes to the listed service. Existing Apple Calendar subscriptions for your whole library pick up dated movies automatically.
- A **Paid rental** label means the film costs extra. A general **OTT release** is a streaming listing. Check the service for pricing, subscription inclusion and current availability.

The calendar covers about four weeks ahead and two months back. Search can find titles outside that window. **OTT date unknown** means Next Up has no matching India streaming date, including for older films. Dates can be missing or change. The app matches a film by its catalog ID, so it can combine multiple services for one release while keeping remakes and TV series separate.

## Check off seasons with Watchlist

Open **Watchlist** to see what you’ve watched and what’s still available to watch. Use the service filter to narrow the list.

- Open any show and check **Season 1**, **Season 2**, and any other seasons you’ve seen. Each checkbox applies only to that season. Uncheck it to clear its watched marks.
- **Continue watching** shows your next unwatched season. Use **Season done** to check it off directly. For an airing season, **Catch up** checks off the episodes already released and leaves later episodes for when they come out.
- Use **Episode details** if you want to make a more precise correction. Existing episode checkmarks still count toward season progress.
- **Saved for Later** holds shows and films you save from search, Discover, or a show's details. Newly saved titles stay off the release calendar until you start tracking them or add them to My library.
- **Caught up** lists shows with no released episodes left to watch. The next released episode moves the show back to Continue watching.
- Episodes released together stay in the backlog until you check them off. In **Calendar**, **Show past releases** lets you revisit the original date and see how many episodes dropped together.

Watch progress and Saved for Later are included in local backups and JSON exports. Checkmarks are yours to set and follow TVmaze’s recorded U.S. and Indian release dates.

## Discover shows and movies with Discover

Open **Discover → New premieres**. **All releases** shows dated movie releases, series debuts and season premieres in date order. **Top matches** ranks them against your library. Select **Format → Movies · India OTT** to see only films. Choose **Indian languages** or an individual language, then narrow the results by service. **Show more** expands each list, including releases from the past 60 days.

India combines TVmaze with OTTweek’s release calendar and selected announcements from Netflix, About Amazon India, and JioStar. That includes both Indian originals and international series scheduled for India. A release appears once with all listed platforms and its source links. The platform filter matches any service on the card. The view checks for new dates during use and keeps saved results if a source is temporarily unavailable.

Use **Based on** to select a single followed show or movie. **Similar titles** looks beyond the upcoming calendar, including recently listed movies and the wider TVmaze catalog. Choose **More like this** in a title’s details for a shortcut.

Ranking runs on your Mac. It compares themes, genres and plot descriptions across TV and film, with extra weight for shared movie cast, directors and language when available. In mixed results, every four picks make room for at least one movie when enough films match. Your followed and saved titles stay out of personalized picks. The full release browser still shows them with their status.

- **Add** puts a recommendation in My library and adds its known dates to your calendar. An announcement can track a premiere before a full episode schedule is published.
- **Save for Later** keeps the recommendation in Watchlist.
- **More like this** on a recommendation card gives similar titles more weight in the combined feed. Click it again to remove that preference.
- **Not interested** hides a title. Use **Hidden titles → Show again** if you change your mind.

Recommendation feedback is saved locally and included in JSON backups.

## Season status and “Coming soon”

Shows stay in your list after a season finishes.

- **Coming soon:** a future season premiere has an announced date. Open the show for its countdown.
- **Airing / New today / Premieres today:** the provider lists upcoming or today's releases.
- **Renewed · date TBA:** a further season is listed, or you have saved a confirmed renewal, without an announced premiere date.
- **Return date unannounced:** no upcoming date or confirmed next season is available.
- **Series ended:** the provider lists the series as ended and there are no upcoming episodes.
- **Cancelled:** you have saved a confirmed cancellation with a source link.

In a show's details, **Confirmed season status** lets you record a verified renewal or cancellation. An HTTPS source link is required. The app does not guess whether an ended series was cancelled or completed as planned.

## Enable Mac reminders

1. Open **Settings → Release reminders**.
2. Turn on **Mac notifications** and allow the macOS permission prompt.
3. Choose how early to be reminded about **season and movie premieres** and **episode releases**. If a movie’s advance reminder has already passed, Next Up can still remind you on release day.
4. Choose the reminder hour.
5. Use **Send test notification** to check delivery.

Open a title to adjust its reminders.

**Reminder times use your Mac's local time zone.** Events retain their U.S. or India release date. Availability times can vary.

If permission is denied, enable Next Up in **System Settings → Notifications**, then try the switch again. The app schedules up to the next 60 reminders and updates that schedule as dates or settings change. Focus modes and macOS notification settings can affect presentation.

## Live Apple Calendar subscription

Use a subscription when you want Apple Calendar to pick up movie releases, new episodes, moved dates, and changes to your followed list automatically.

1. Open Next Up and go to **Settings → Your calendar, too**.
2. Click **Subscribe in Apple Calendar**.
3. In Calendar, confirm **Subscribe**.
4. Give the calendar a name, such as **Next Up**.
5. Set **Location** to **On My Mac**.
6. Set **Auto-refresh** to **Every hour**, or your preferred interval, and finish setup.

Calendar controls the fetch interval. You can refresh sooner with **View → Refresh Calendars**. To change the interval later, control-click the subscription in Calendar and choose **Get Info**.

If the button does not open the subscription prompt, click **Copy subscription link**. In Apple Calendar, choose **File → New Calendar Subscription**, paste the link, then follow the steps above. You can subscribe to a single title from its detail panel instead of subscribing to the whole list.

### What updates, and when

- The subscription reflects your followed titles and their provider-listed dates, including recent releases from the last 90 days and all announced future releases.
- A moved episode or movie keeps the same event identity, so Calendar can update its date.
- Removing a title removes its entries from the feed on Calendar's next refresh.
- Subscription events are read-only in Apple Calendar. Change the followed list in Next Up.
- The subscription address stays the same across app restarts and in-app backup restores.
- **Keep Next Up running in the menu bar for Calendar to fetch updates.** When your Mac is asleep or the app is quit, Calendar keeps previously fetched events and can fetch again after the app returns.
- This is a **local Mac subscription**. Its loopback address cannot be fetched by your phone, iCloud servers, or Google Calendar's servers. Choose **On My Mac**, not iCloud.

The feed stays on this computer and uses a private subscription key. Keep its link private. It does not publish your list online or require permission to read your other calendars.

### One-time calendar export

**Export all releases (.ics)** saves a snapshot you can import into Apple Calendar or Google Calendar. A single-title export is also available in its details.

The exported file does not update automatically. Use the live subscription for ongoing updates in Apple Calendar on this Mac. Avoid importing repeated snapshots into the live subscription; choose one approach for the same shows to prevent overlapping calendars.

[Apple's subscription instructions](https://support.apple.com/guide/calendar/subscribe-to-calendars-icl1022/mac)

## Automatic backups and restore

Open **Settings → A little peace of mind**.

- A local daily backup is created while the app runs. The latest **14 daily backups** are retained.
- **Back up now** creates an additional manual backup.
- **Export JSON** saves a portable backup containing your followed list, cached schedules, reminder preferences, confirmed statuses, and activity history.
- **Restore JSON file** lets you choose an exported backup.
- **Restore** beside a saved local backup restores that version.

Restoration replaces your current list and reminder preferences. The app validates the backup first, asks you to confirm in the interface, and saves a **Before restore** safety backup before making changes. Use that safety backup to reverse a restore.

An intentionally empty list remains empty after a restart or restore. Restoring through the app preserves the calendar subscription key, so you do not need to subscribe again.

## Where your data lives

Use **Settings → Show data folder**, or open this folder in Finder with **Command + Shift + G**:

```text
~/Library/Application Support/Next Up
```

| Item | Purpose |
| --- | --- |
| `next-up.sqlite` | Your list, cached schedules, settings, activity, and local calendar key |
| `backups/` | Daily, manual, and pre-restore JSON backups |
| `app.log` | Local service diagnostics |

To make a complete folder backup, **quit Next Up first**, then copy this folder. Copying or updating `Next Up.app` does not replace your data folder.

On another Mac, install the app and use **Restore JSON file** to bring over your list. This build is for **Apple Silicon Macs running macOS 13.5 or newer**. It is locally signed for personal use, not notarized for public App Store distribution.

## Internet access and privacy

The app displays saved dates immediately and checks for updated schedules in the background. It checks periodically while running, with a six-hour provider cache. The refresh button requests an earlier check.

TV searches go to TVmaze. Movie searches go to OTTweek and may use JustWatch India. Public release calendars and poster downloads also use the internet. Your watch history and recommendation feedback stay on this Mac. Cached schedules, the included artwork, and fonts work offline. Failed refreshes leave your saved data available and show a notice.

Both the app service and calendar feed listen only on this computer's loopback interface. The app does not call ChatGPT, OpenAI, or the earlier hosted site. A phone cannot connect to this local address.

## Troubleshooting

### The app does not open

Open `~/Applications/Next Up.app` directly in Finder. If you still have a running copy, bring it forward using the menu-bar icon. Quit and reopen the app if its local service has stopped.

### Calendar shows old dates or cannot refresh

Keep Next Up running, then use **View → Refresh Calendars** in Apple Calendar. Check that the subscription is saved **On My Mac**. If the app reports a calendar port conflict, quit other copies of Next Up and reopen it.

The app uses local port **43817** for its stable subscription feed. Do not expose this port to the internet. If the data folder is deleted or replaced with a different Mac's database, copy the new subscription link and subscribe again.

### Notifications do not appear

Check Next Up's notification permission and your Mac's Focus settings. Make sure global reminders and the relevant per-show option are enabled. Only future reminder times can be scheduled.

### Search or fresh dates fail

Check your internet connection and try again. TVmaze or OTTweek may be temporarily unavailable. Your saved list and dates remain available.

### A restore fails

Choose a Next Up JSON backup under 12 MB. Invalid or incomplete files are rejected before your saved list is changed. You can also restore one of the app's existing local backups.

## Build or develop from source

Source development requires Node.js 22.13 or newer. Building the Mac bundle also requires Xcode's command-line tools and an Apple Silicon Mac. The packaged app itself includes its own Node runtime.

From Terminal:

```sh
git clone https://github.com/imfeelingtheagi/next-up.git
cd next-up
npm ci
npm run check
npm test
npm run desktop:build
```

The first desktop build downloads a standalone Node runtime from the official Node.js site and checks its SHA-256 checksum. Later builds reuse the local cache. Output is `release/Next Up.app`.

Quit the running app before replacing the installed copy with a rebuilt bundle. Your Application Support data is retained.

| Command | Purpose |
| --- | --- |
| `npm start` | Opens the build copy of the Mac app when available; otherwise starts the browser version. |
| `npm run desktop:build` | Builds and locally signs the self-contained Mac app. |
| `npm run desktop:dmg` | Builds and verifies the distributable DMG and its SHA-256 checksum in `release/`. |
| `npm run desktop:open` | Opens `release/Next Up.app`. |
| `npm run build` | Builds only the browser interface. |
| `npm run serve` | Runs the browser version at `http://127.0.0.1:4317` without opening a browser. |
| `npm run check` | Checks TypeScript types. |
| `npm test` | Runs storage, server, activity, reminder, backup, and calendar tests. |

The browser version uses the desktop database once it exists. Quit the desktop app before using the browser server for development. Native notifications, login startup, and the stable subscription feed are provided by the Mac app.

## Publish a release

Use a new tag matching the app version. For example, the commands below publish `v3.0` for bundle version `3.0.0`. GitHub Actions tests the tagged source, builds the Apple Silicon installer, and publishes the DMG and checksum to GitHub Releases.

~~~sh
git tag -a v3.0 -m 'Next Up v3.0'
git push origin v3.0
~~~

## Earlier hosted copy

The earlier hosted deployment is separate from this repository and the Mac app. The hosting files in the source are historical deployment records.

## Credits

Movie search and India release listings come from [OTTweek](https://ottweek.com/), [OTT Friday](https://ottfriday.com/) and [JustWatch India](https://www.justwatch.com/in), with artwork from [TMDB](https://www.themoviedb.org/). Two local release notes clarify the [Vibe India date](https://www.keralatv.in/ott-release-guide/vibe/) and [Ramayana rental window](https://www.jiostar.com/news/jiohotstar-and-prime-focus-studios-come-together-to-bring-indias-generational-cinematic-phenomenon-namit-malhotras-ramayana-to-every-indian-home-on-17th-december/).

Data and artwork: [TVmaze](https://www.tvmaze.com), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Fonts: DM Sans and Manrope, under the SIL Open Font License; see [DM Sans license](public/fonts/OFL-DM-Sans.txt) and [Manrope license](public/fonts/OFL-Manrope.txt). The packaged Node runtime includes its license in the app's resources.


### Optional Developer ID distribution

Local development defaults to ad hoc signing. For a distribution build on an Apple Silicon Mac that already has a Developer ID Application identity and an Apple notarytool Keychain profile, use the environment variables below with your own identity and profile.

```sh
NEXT_UP_SIGN_IDENTITY='Developer ID Application: Name (TEAMID)' \
NEXT_UP_NOTARY_PROFILE='next-up-notary' \
npm run desktop:dmg
```

This distribution command submits the clean app archive and disk image to Apple, then staples and validates the tickets. No library is included. Without these variables, release builds stay ad hoc signed. The tag workflow continues to use the default build. The local app build never submits anything for notarization.
