// iOS smoke test of a live web game in Mobile Safari (iOS Simulator). It taps and looks like a player;
// it holds no game code, no level data and no keys. The target comes from a repository secret and the
// game's selectors and taps from games/<GAME_ID>.json (see README.md).
// Exit code 1 when any check fails: the caller (/release in the game repo) then stops.
import { remote } from 'webdriverio';
import { css, loadGame } from './lib/game.mjs';
import { runSteps } from './lib/steps.mjs';
import { checkSafeArea, checkScreenshot } from './lib/screen.mjs';
import { cutOffHost } from './lib/network.mjs';

const URL = process.env.SMOKE_URL;
if (!URL) throw new Error('SMOKE_URL is not set');
const game = loadGame(process.env.GAME_ID ?? '');

const results = [];
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

async function check(browser, name, body) {
  const started = Date.now();
  try {
    const note = await body();
    console.log(`✓ ${name}${note ? ` (${note})` : ''} [${Math.round((Date.now() - started) / 1000)} s]`);
    results.push({ name, ok: true });
  } catch (error) {
    console.log(`✗ ${name}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    results.push({ name, ok: false });
    await checkScreenshot(browser, `fail-${slug(name)}`).catch(() => undefined);
  }
}

/** A check the step file leaves out is reported as skipped, not passed. */
function skip(name, missing) {
  console.log(`– ${name}: skipped (no "${missing}" in the step file)`);
}

const isControlled = (browser) => browser.execute(() => !!navigator.serviceWorker?.controller);

async function openHome(browser) {
  await (await browser.$(css(game.home))).waitForDisplayed({ timeout: 30_000 });
}

async function expectFullMode(browser, when) {
  if (!game.fullMode) return;
  if (!(await (await browser.$(css(game.fullMode))).isExisting()))
    throw new Error(`${when}: not in full mode (${game.fullMode} not found)`);
}

async function run(browser) {
  await check(browser, game.fullMode ? 'boots in full mode, not demo' : 'boots to the home screen', async () => {
    await browser.url(URL);
    await openHome(browser);
    await expectFullMode(browser, 'first visit');
  });
  await check(browser, 'service worker takes control (offline-ready)', async () => {
    await browser.waitUntil(() => isControlled(browser), { timeout: 30_000, timeoutMsg: 'no controller' });
  });
  if (game.updatePrompt)
    await check(browser, 'no update prompt on the first visit', async () => {
      await browser.pause(10_000);
      if (await (await browser.$(css(game.updatePrompt))).isExisting())
        throw new Error('"Update available" is shown to a first-time player');
    });
  else skip('no update prompt on the first visit', 'updatePrompt');
  await check(browser, 'home, portrait: safe area + screenshot', async () => {
    await checkSafeArea(browser, 'home portrait');
    await checkScreenshot(browser, 'home-portrait');
  });
  await check(browser, 'level 1 opens with a tap', async () => {
    await runSteps(browser, game.openLevel);
    await checkSafeArea(browser, 'level portrait');
    await checkScreenshot(browser, 'level-portrait');
  });
  await check(browser, 'level 1 cleared through the UI', async () => {
    const { note } = await runSteps(browser, game.playLevel);
    await checkScreenshot(browser, 'level-cleared');
    return note;
  });
  await check(browser, 'progress survives a reload', async () => {
    await browser.refresh();
    await openHome(browser);
    if (game.afterReload) await runSteps(browser, game.afterReload);
    else return 'home shown; no "afterReload" steps to check progress';
  });
  // Rotation comes after the level is played, so a layout change cannot get in the way of the plan.
  await check(browser, 'next level, landscape: safe area + screenshot', async () => {
    await runSteps(browser, game.openLevel);
    await browser.setOrientation('LANDSCAPE');
    await browser.pause(1500);
    try {
      await checkSafeArea(browser, 'level landscape');
      await checkScreenshot(browser, 'level-landscape');
    } finally {
      await browser.setOrientation('PORTRAIT');
      await browser.pause(1500);
    }
  });
  if (game.offlineProbe)
    await check(browser, 'starts offline after the first visit', async () => {
      const blocked = await cutOffHost(URL);
      const isReachable = await browser.execute(
        (probe) =>
          fetch(`${probe}${probe.includes('?') ? '&' : '?'}probe=${Date.now()}`, { cache: 'no-store' }).then(
            () => true,
            () => false,
          ),
        game.offlineProbe,
      );
      if (isReachable) throw new Error(`still online after blocking ${blocked} addresses`);
      await browser.refresh();
      await openHome(browser);
      await expectFullMode(browser, 'offline start');
      await checkScreenshot(browser, 'home-offline');
    });
  else skip('starts offline after the first visit', 'offlineProbe');
}

const browser = await remote({
  hostname: '127.0.0.1',
  port: 4723,
  logLevel: 'error',
  connectionRetryTimeout: 900_000,
  connectionRetryCount: 0,
  capabilities: {
    platformName: 'iOS',
    browserName: 'Safari',
    'appium:automationName': 'XCUITest',
    'appium:udid': process.env.SIM_UDID,
    'appium:platformVersion': process.env.SIM_IOS,
    // WebDriver clicks on the elements, not native taps: on iOS 26 Safari (address bar at the bottom)
    // Appium's native taps land off target for small and low buttons. Native touch is a follow-up.
    'appium:nativeWebTap': false,
    // a fresh runner's first iOS boot (data migration) takes minutes, longer than Appium's 2-minute default
    'appium:simulatorStartupTimeout': 900_000,
    // the first session builds WebDriverAgent with xcodebuild: that takes minutes on a fresh runner
    'appium:wdaLaunchTimeout': 900_000,
    'appium:wdaConnectionTimeout': 900_000,
    'appium:newCommandTimeout': 300,
  },
});
try {
  await run(browser);
} finally {
  await browser.deleteSession().catch(() => undefined);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exitCode = 1;
