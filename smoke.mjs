// iOS smoke test of a live web game in Mobile Safari (iOS Simulator). It taps and looks like a player;
// it holds no game code, no level data and no keys. The target comes from the SMOKE_URL secret.
// Exit code 1 when any check fails: the caller (/release in the game repo) then stops.
import { remote } from 'webdriverio';
import { clearLevel } from './lib/play.mjs';
import { checkSafeArea, checkScreenshot } from './lib/screen.mjs';
import { cutOffHost } from './lib/network.mjs';

const URL = process.env.SMOKE_URL;
if (!URL) throw new Error('SMOKE_URL is not set');

const results = [];
const byTestId = (browser, id) => browser.$(`[data-testid="${id}"]`);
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

const mode = (browser) => browser.execute(() => document.documentElement.dataset.mode ?? '');
const isControlled = (browser) => browser.execute(() => !!navigator.serviceWorker?.controller);

async function openHome(browser) {
  await (await byTestId(browser, 'featured')).waitForDisplayed({ timeout: 30_000 });
}

async function run(browser) {
  await check(browser, 'boots in full mode, not demo', async () => {
    await browser.url(URL);
    await openHome(browser);
    const m = await mode(browser);
    if (m !== 'full') throw new Error(`mode is "${m}"`);
  });
  await check(browser, 'service worker takes control (offline-ready)', async () => {
    await browser.waitUntil(() => isControlled(browser), { timeout: 30_000, timeoutMsg: 'no controller' });
  });
  await check(browser, 'no update prompt on the first visit', async () => {
    await browser.pause(10_000);
    if (await (await byTestId(browser, 'update-toast')).isExisting())
      throw new Error('"Update available" is shown to a first-time player');
  });
  await check(browser, 'home, portrait: safe area + screenshot', async () => {
    await checkSafeArea(browser, 'home portrait');
    await checkScreenshot(browser, 'home-portrait');
  });
  await check(browser, 'level 1 opens with a tap', async () => {
    await (await byTestId(browser, 'play')).click();
    await (await byTestId(browser, 'run')).waitForDisplayed({ timeout: 15_000 });
    await checkSafeArea(browser, 'level portrait');
    await checkScreenshot(browser, 'level-portrait');
  });
  await check(browser, 'level 1 cleared by tapping a plan together', async () => {
    const runs = await clearLevel(browser);
    await checkScreenshot(browser, 'level-cleared');
    return `${runs} runs`;
  });
  await check(browser, 'progress survives a reload', async () => {
    await browser.refresh();
    await openHome(browser);
    if (!(await (await byTestId(browser, 'level-l2')).isEnabled()))
      throw new Error('level 2 is still locked after clearing level 1');
  });
  // Rotation comes after the level is played, so a layout change cannot get in the way of the plan.
  await check(browser, 'level 2, landscape: safe area + screenshot', async () => {
    await (await byTestId(browser, 'play')).click();
    await (await byTestId(browser, 'run')).waitForDisplayed({ timeout: 15_000 });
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
  await check(browser, 'starts offline after the first visit', async () => {
    const blocked = await cutOffHost(URL);
    const isReachable = await browser.execute(() =>
      fetch(`/api/boot?probe=${Date.now()}`, { cache: 'no-store' }).then(
        () => true,
        () => false,
      ),
    );
    if (isReachable) throw new Error(`still online after blocking ${blocked} addresses`);
    await browser.refresh();
    await openHome(browser);
    const m = await mode(browser);
    if (m !== 'full') throw new Error(`offline start is in "${m}" mode`);
    await checkScreenshot(browser, 'home-offline');
  });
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
