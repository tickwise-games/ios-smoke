# ios-smoke

Plays a live web game in **Mobile Safari on the iOS Simulator**, like a player: it taps and looks, and
nothing else. No game source, no level data, no keys. The target URL is the `SMOKE_URL` repository
secret, so it never appears in this repo or in the run logs.

Run it by hand or from a release script:

```sh
gh workflow run ios-smoke.yml -R tickwise-games/ios-smoke
gh run watch -R tickwise-games/ios-smoke --exit-status "$(gh run list -R tickwise-games/ios-smoke -w ios-smoke.yml -L 1 --json databaseId -q '.[0].databaseId')"
```

It never runs on push or on a schedule. Standard GitHub-hosted runners are free for public repositories;
never switch to a `-large`/`-xlarge` runner label, those are billed.

## Checks

1. boots in full mode (not demo)
2. the service worker takes control
3. no "Update available" on the first visit
4. no button outside the safe area (portrait home and level, landscape level) + non-blank screenshots
5. level 1 opened and cleared through the UI only (WebDriver clicks on the visible buttons; it searches
   for a working plan, it knows no solution)
6. progress survives a reload
7. starts in full mode offline after the first visit (the game's host is blocked with `pf`)

Screenshots are checked on the runner and never uploaded: Safari's address bar shows the target's
domain, and a public repo's artifacts are downloadable by anyone.

Not covered yet: Add to Home Screen (standalone mode), the update prompt after a new deploy, and real
touch input (Appium's native taps miss on iOS 26 Safari, so the audio unlock on first touch is untested).
