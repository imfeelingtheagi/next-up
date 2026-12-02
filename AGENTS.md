# Local-only application

The user explicitly wants this tracker to run locally without ChatGPT hosting or runtime usage. Preserve that choice on future edits.

- Build the Mac app with `npm run desktop:build`, run with `npm start`, and verify with `npm run check` and `npm test`.
- The active app uses `desktop/NextUp.swift`, `local/`, `app/tracker.tsx`, and `dist-local/`. The desktop database is `~/Library/Application Support/Next Up/next-up.sqlite`; the original `.local-data` database is retained as a migration source.
- Preserve the user's local database and imported show list. Do not commit `.local-data/`.
- Do not publish, upload source, or create a hosted Site unless the user explicitly requests hosting again.
- `.openai/hosting.json` and the earlier Cloudflare/Vinext files are historical deployment records. They are not part of the local runtime.
