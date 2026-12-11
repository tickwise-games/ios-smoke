# ios-smoke

Plays a live web game in **Mobile Safari on the iOS Simulator**, like a player: it taps and looks, and
nothing else. No game source, no level data, no keys. Each game's URL is the `SMOKE_URL_<GAME>`
repository secret, so it never appears in this repo or in the run logs.

Run it by hand or from a release script, with the game's name (lowercase, `a-z 0-9 _`):

```sh
gh workflow run ios-smoke.yml -R tickwise-games/ios-smoke -f game=<game>
gh run watch -R tickwise-games/ios-smoke --exit-status "$(gh run list -R tickwise-games/ios-smoke -w ios-smoke.yml -L 1 --json databaseId -q '.[0].databaseId')"
```

`game` is required: a run without it fails at once.

The game's name, its URL's host and the host's first label are masked in the log. Nothing is uploaded.

It never runs on push or on a schedule. Standard GitHub-hosted runners are free for public repositories;
never switch to a `-large`/`-xlarge` runner label, those are billed.

## Adding a game

1. Add the secret: `gh secret set SMOKE_URL_<GAME> -R tickwise-games/ios-smoke` (paste the URL).
2. `npm run game-file -- <game>` prints its step file, `games/<id>.json`: the id is the first 16 hex
   digits of sha256(name), so this public repo never names a game. Run it locally only.
3. Write the step file (below), then `npm run check-games`.

### Step files

Selectors and taps only: no game code, no level data, no answers. A selector is CSS, where a leading
`@name` stands for `[data-testid="name"]` and `{id}` for the current `search` item. Unknown keys fail
`check-games`; [lib/game.mjs](lib/game.mjs) is the exact definition.

| key | |
| --- | --- |
| `home` | shown when the home screen is ready |
| `fullMode` | optional; present only in full mode (not demo) |
| `updatePrompt` | optional; the "Update available" prompt, which must not show on a first visit |
| `offlineProbe` | optional; a same-origin path that needs the network (offline check is skipped without it) |
| `openLevel` | steps from home to a playable level; also used for the next level, landscape |
| `playLevel` | steps that clear level 1 |
| `afterReload` | optional; steps on home after a reload that prove progress was saved |

Steps: `{"tap": sel}` (with `"gone": true` the element must disappear, or the tap missed),
`{"waitFor": sel}`, `{"waitGone": sel}`, `{"expectEnabled": sel}`, `{"pause": ms}`,
`{"until": {"<outcome>": sel, …}, "expect"?: "<outcome>"}` (waits until one is shown), and `search`.
Any step takes `"timeout"` (ms) and `"message"` (the error text on failure).

`{"search": {items, value, down, up, maxSteps, attempt, success, retry}}` plays like a new player with
steppers: for each item in turn (`items`, e.g. `"@card-{id}"`), it sets the others to their lowest and that
one 0…`maxSteps` taps of `up`, watching `value` change, runs the `attempt` steps, and stops when their last
`until` outcome is `success`; otherwise it runs `retry` and tries the next setting. It knows no solution.

## Checks

1. boots in full mode (not demo)
2. the service worker takes control
3. no "Update available" on the first visit
4. no button outside the safe area (portrait home and level, landscape level) + non-blank screenshots
5. level 1 opened and cleared through the UI only, by the game's step file (WebDriver clicks on the
   visible buttons; it knows no solution)
6. progress survives a reload
7. starts in full mode offline after the first visit (the game's host is blocked with `pf`)

Opening the Safari session is retried up to 3 times (WebDriverAgent that never starts, or Safari's web
inspector that is late), restarting Appium and rebooting the simulator in between. Each attempt is bounded
so the run still ends inside the 45-minute cap; see [lib/session.mjs](lib/session.mjs).

Screenshots are checked on the runner and never uploaded: Safari's address bar shows the target's
domain, and a public repo's artifacts are downloadable by anyone.

Not covered yet: Add to Home Screen (standalone mode), the update prompt after a new deploy, and real
touch input (Appium's native taps miss on iOS 26 Safari, so the audio unlock on first touch is untested).
