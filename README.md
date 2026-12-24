# Rowdy Jacks

A live five-in-a-row card and chip game for 2 to 12 people, plus solo play against the
computer. See [docs/design.md](docs/design.md) for the rules and design decisions.

On Windows, keep the project in a short path such as `C:\Users\you\rowdy-jacks`. Deep
folders pass the 260-character limit and the local server will not start.

## Run it on this PC

```powershell
npm install
npm start
```

Then open http://localhost:8787. Use http://127.0.0.1:8787 as a second player.

## Check it

| Command | What it covers | Needs |
|---|---|---|
| `npm test` | Every rule, plus 125 simulated full games | nothing |
| `npm run typecheck` | Types | nothing |
| `npm run test:live` | Multiplayer, reconnecting, timers, cheating, bad input | `npx wrangler dev --port 8799 --var TIME_SCALE:0.02` running |
| `node test/offline.ts` | Install and offline support, in Edge | `npm start` running |
| `node test/family.ts` | Pictures, chips, messages, hints, sounds, turning the board and scores, in Edge | the same server as `test:live` |
| `node test/update.ts` | Updating on opening and during play, across releases, in Edge | nothing |

## Publish an update

Live at https://rowdy-jacks.pokiepokie.workers.dev, on Cloudflare's free plan.

Cloudflare publishes every change to the main branch on GitHub by itself, once the
repository is connected (below). It runs the tests first, and a failing change is not published.
Raise the version in `package.json` so you can see at the bottom of the start screen that
it arrived.

When someone next opens the game it updates itself. If a release lands while they are
already playing, it asks first. Games in progress survive an update.

### Connect GitHub to Cloudflare (once)

In the Cloudflare dashboard open Workers & Pages, `rowdy-jacks`, Settings, Builds, Connect.
Choose the GitHub repository and its main branch, then set:

| Setting | Value |
|---|---|
| Build command | `npm run release-check` |
| Deploy command | `npx wrangler deploy` |

### Publish from a PC instead

```powershell
npx wrangler login
npm run deploy
```
If a release goes wrong, `npx wrangler rollback` restores the previous one. It cannot go back
past 1.1.0, because that release added storage for the family scoreboard.

## Android app

The Android app (`com.rowdyjacks.app`) is a Trusted Web Activity: a thin, full-screen shell
around the live site. Changes to the game reach it through the website, with no new APK.

It only needs rebuilding if the web address, name, icon or package changes:

1. Copy `android/twa-manifest.json` and the signing key into an empty folder. Raise
   `appVersionCode`.
2. Run `npx @bubblewrap/cli build` there, then install the new APK over the old one.

`public/.well-known/assetlinks.json` holds the fingerprint of the signing key. If it does not
match, the app shows a browser address bar. The key is not in this repository. Keep a private
backup: without it, new versions cannot be installed over the old app.
