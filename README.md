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
| `node test/update.ts` | The update prompt, across two releases, in Edge | nothing |

## Publish an update

Live at https://rowdy-jacks.pokiepokie.workers.dev, on Cloudflare's free plan.

```powershell
npx wrangler login
npm version patch --no-git-tag-version
npm run deploy
```

Sign in only once per PC. The version number shows at the bottom of the start screen.
When someone next opens the app, or returns to it, it asks "Update available" with
"Update now" and "Later". Games in progress survive an update.

If a release goes wrong, `npx wrangler rollback` restores the previous one. It cannot go back
past 1.1.0, because that release added storage for the family scoreboard.

## Android app (not built yet)

The Android app is a Trusted Web Activity: a thin, full-screen shell around the live site,
so it can only be generated once the site has its final address.

1. `npx @bubblewrap/cli init --manifest https://YOUR-ADDRESS/manifest.webmanifest`
   (it installs Java and the Android SDK, and asks you to accept Google's licence).
2. `npx @bubblewrap/cli build` makes an APK to install on phones.
3. Put the generated `assetlinks.json` in `public/.well-known/` and deploy again. Without
   it the app shows a browser address bar.
4. Back up the signing key. Updates must be signed with the same key.

Changes to the game reach the Android app through the website, with no new APK.
