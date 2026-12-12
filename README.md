# Hold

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

SQLite stores completed streaks and random browser IDs. The page shows the last
five streaks and the all-time best. A browser ID counts once across visits, unless
local storage is cleared or unavailable. IDs and heartbeats are client-provided.
The time limit bounds each hold but doesn't prevent automated play.

## Publish

The source stays in this private repository. The frontend is served from the
existing Astro site's `public/hold/` directory at `https://www.davidhu.io/hold/`.
GitHub Pages doesn't run the Worker. No DNS change is needed.

1. Sign in to your Cloudflare account with `npx wrangler login --device` on a
   remote devbox or `npx wrangler login` locally. Run `npx wrangler whoami` to
   confirm the account. [Workers Free](https://developers.cloudflare.com/durable-objects/platform/pricing/)
   supports this SQLite-backed Durable Object. Run `npm run deploy:worker` when
   ready to make the backend public. Wrangler configures the storage and binding
   from `wrangler.jsonc`. Keep the printed workers.dev hostname for the frontend.
2. With the site checked out alongside this repo, run
   `VITE_SOCKET_URL=wss://hold.<your-subdomain>.workers.dev/hold/socket npm run stage:site`
   after substituting the real hostname. This builds the client and copies
   only its static files to the local site checkout.
3. Review and commit `public/hold/` in the site repository. Its existing Pages
   workflow publishes changes on main. Verify the Live indicator and a handoff
   between two browsers.

For a local Worker bundle check without deployment, run
`npx wrangler deploy --dry-run`. Never put credentials in a Vite variable.
