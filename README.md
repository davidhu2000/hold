# Hold

[Play Hold](https://www.davidhu.io/hold/)

One button for everyone. Pass a streak to another person by overlapping holds.
The last release ends it. Each turn lasts at most 60 seconds.

## Run locally

Use Node 24 and npm. Run `npm ci && npm run dev` and open
[localhost:8787/hold/](http://localhost:8787/hold/). Use a second browser profile
to join as a different contributor. Restart the command after editing the frontend.

## How it works

React and Vite build a static page under `dist/hold/`. A Cloudflare Worker routes
`/hold/socket` to one global Durable Object. The server owns the clock and
broadcasts state changes. Clients render elapsed time locally. Closing a socket
releases its hold. If a connection silently dies, the lease expires after nine
seconds without a heartbeat.

The online count includes visible spectators and groups tabs by browser ID.
Hidden tabs leave immediately. Silent connections drop from the count after
45 seconds. Each browser keeps its character across turns. The server reserves
its spot until release and marks your own spot with an arrow. The crowd shows
up to 60 characters. **Holding now** always shows the full count.

SQLite stores completed streaks and random browser IDs. The page shows the last
five streaks and the all-time best. A browser ID counts once across visits, unless
local storage is cleared or unavailable. IDs and heartbeats are client-provided.
The time limit bounds each hold but doesn't prevent automated play.

## Streak obituaries

Open the obituary below the button after a streak ends or choose a streak from
**Recent streaks**. Copying or sharing includes a permanent `#rip-<number>`
link. The card opens without interrupting anyone else's game.

Each browser counts once per streak, even across multiple turns. A last-second
save means joining the sole holder in their last second and staying past the
end of that turn. Cloudflare
country codes are counted separately from browser IDs, then discarded at the
end of each streak. Personal hold times are available to the same browser for
the five most recent streaks and are excluded from shared text and links.
Older streaks recorded before this feature show only their time and duration.

## Publish

[GitHub Pages](https://github.com/davidhu2000/hold/actions/workflows/pages.yml)
publishes the contents of `dist/hold/` on each push to `main`. It inherits the
personal site's domain and serves the frontend at `https://www.davidhu.io/hold/`.
The workflow sets `VITE_SOCKET_URL` to the public Worker WebSocket URL.
Never put credentials in a Vite variable.

### Cloudflare backend

Open [Cloudflare Worker](https://github.com/davidhu2000/hold/actions/workflows/worker.yml)
and choose **Run workflow** on `main`. Leaving **Publish the Worker to Cloudflare**
unchecked builds the app and checks the Worker bundle without credentials or deployment.
Pushes never deploy the Worker.

For a live deployment, follow [Cloudflare's GitHub Actions setup](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
to create a token scoped to the target account. For this workers.dev deployment,
keep **Workers Scripts Write** from the **Edit Cloudflare Workers** template.
No zone access or KV permissions are needed. If using granular roles instead,
[Cloudflare requires Workers Admin for initial creation](https://developers.cloudflare.com/workers/authorization/workers/).
After creation, you can limit the token to **Editor** for the individual `hold` Worker.
Add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as
[repository secrets](https://github.com/davidhu2000/hold/settings/secrets/actions).
Check the publish box and run the workflow. If the Worker hostname changes, update
`VITE_SOCKET_URL` in the Pages workflow. Wrangler configures the SQLite-backed Durable Object
from `wrangler.jsonc`.

For a local deployment instead, use `npx wrangler login --device` on a devbox
or `npx wrangler login` locally, confirm the account with `npx wrangler whoami`,
then run `npm run deploy:worker`.

For a local Worker bundle check without deployment, run
`npx wrangler deploy --dry-run`.
