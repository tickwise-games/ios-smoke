// Opens the Appium/Safari session, retrying setup flakiness: WebDriverAgent that never starts listening, or
// Safari's web inspector that reports no page in time. Between attempts it restarts Appium (and so
// WebDriverAgent) and reboots the simulator. Each attempt gets a bounded share of the time left before the
// job's cap, so a stuck attempt cannot use up the run.
import { execFileSync, spawn } from 'node:child_process';
import { openSync, readFileSync, writeFileSync } from 'node:fs';
import { remote } from 'webdriverio';

const ATTEMPTS = 3;
const ATTEMPT_MAX_MS = 600_000; // the HTTP client gives up on a session request at about 10 minutes anyway
const ATTEMPT_MIN_MS = 240_000; // a good session took 2.5-5 minutes: no point starting one with less
const RESERVE_FOR_CHECKS_MS = 6 * 60_000; // the checks themselves take about 2.5 minutes
const JOB_CAP_MS = 45 * 60_000; // timeout-minutes in the workflow

const APPIUM_PID = 'appium.pid';
const APPIUM_LOG = 'appium.log';
const APPIUM_STATUS = 'http://127.0.0.1:4723/status';

const firstLine = (error) => (error instanceof Error ? error.message : String(error)).split('\n')[0];
const seconds = (ms) => `${Math.round(ms / 1000)} s`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 300_000 });

function capabilities(attemptMs) {
  const serverMs = attemptMs - 30_000; // Appium fails the request before the client gives up on it
  return {
    platformName: 'iOS',
    browserName: 'Safari',
    'appium:automationName': 'XCUITest',
    'appium:udid': process.env.SIM_UDID,
    'appium:platformVersion': process.env.SIM_IOS,
    // WebDriver clicks on the elements, not native taps: on iOS 26 Safari (address bar at the bottom)
    // Appium's native taps land off target for small and low buttons. Native touch is a follow-up.
    'appium:nativeWebTap': false,
    // the simulator is booted by an earlier step (or by recover() below); a first boot can still be slow
    'appium:simulatorStartupTimeout': serverMs,
    // WebDriverAgent is built in an earlier step, but launching it on the simulator still takes minutes
    'appium:wdaLaunchTimeout': serverMs,
    'appium:wdaConnectionTimeout': serverMs,
    // Safari's web inspector can take longer than the 5 s default to report the page (seen on iOS 26)
    'appium:webviewConnectTimeout': 30_000,
    'appium:newCommandTimeout': 300,
  };
}

/** Restarts Appium (which takes WebDriverAgent down with it) and reboots the simulator. */
async function recover() {
  try {
    process.kill(Number(readFileSync(APPIUM_PID, 'utf8')), 'SIGTERM');
  } catch {
    // already gone
  }
  await sleep(3000);
  try {
    run('pkill', '-f', 'xcodebuild.*WebDriverAgent'); // a leftover WebDriverAgent runner
  } catch {
    // none was running
  }
  const udid = process.env.SIM_UDID;
  try {
    run('xcrun', 'simctl', 'shutdown', udid);
  } catch {
    // already shut down
  }
  run('xcrun', 'simctl', 'boot', udid);
  run('xcrun', 'simctl', 'bootstatus', udid, '-b');

  const log = openSync(APPIUM_LOG, 'a');
  const appium = spawn('appium', ['--log-level', 'info', '--log-no-colors', '--log-timestamp'], {
    detached: true,
    stdio: ['ignore', log, log],
  });
  appium.unref();
  writeFileSync(APPIUM_PID, String(appium.pid));
  for (let i = 0; i < 60; i++) {
    if (await fetch(APPIUM_STATUS).then((r) => r.ok, () => false)) return;
    await sleep(1000);
  }
  throw new Error('Appium did not come back after a restart');
}

/** A WebdriverIO session on the simulator's Safari, after at most ATTEMPTS tries. */
export async function openSession() {
  const started = Number(process.env.JOB_STARTED) * 1000 || Date.now();
  const deadline = started + JOB_CAP_MS - RESERVE_FOR_CHECKS_MS;
  let lastError;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const attemptMs = Math.min(ATTEMPT_MAX_MS, deadline - Date.now());
    if (attemptMs < ATTEMPT_MIN_MS) {
      console.log(`session: no time left for attempt ${attempt} before the job's cap`);
      break;
    }
    const t0 = Date.now();
    try {
      const browser = await remote({
        hostname: '127.0.0.1',
        port: 4723,
        // silent: every failure is reported once, in one line, by this file or by smoke.mjs's check()
        logLevel: 'silent',
        connectionRetryTimeout: attemptMs,
        connectionRetryCount: 0,
        capabilities: capabilities(attemptMs),
      });
      console.log(`session: opened on attempt ${attempt} [${seconds(Date.now() - t0)}]`);
      return browser;
    } catch (error) {
      lastError = error;
      console.log(`session: attempt ${attempt} failed after ${seconds(Date.now() - t0)}: ${firstLine(error)}`);
      if (attempt < ATTEMPTS && deadline - Date.now() >= ATTEMPT_MIN_MS) {
        const r0 = Date.now();
        await recover().then(
          () => console.log(`session: restarted Appium and rebooted the simulator [${seconds(Date.now() - r0)}]`),
          (e) => console.log(`session: recovery failed, trying anyway: ${firstLine(e)}`),
        );
      }
    }
  }
  throw new Error(`could not open a session: ${lastError ? firstLine(lastError) : "no time left before the job's cap"}`);
}
