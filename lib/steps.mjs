// Runs a game's steps (games/<id>.json) through the UI only, the way a player would: tap, wait, look.
// The `search` step knows no solution either: it moves one item's stepper a step at a time until an
// attempt succeeds, the way a new player tries a plan, watches it and adjusts.
import { css, itemTemplate } from './game.mjs';

const DEFAULT_TIMEOUT_MS = 15_000;
const GONE_TIMEOUT_MS = 5000;
const VALUE_CHANGE_TIMEOUT_MS = 5000;

const find = (browser, selector, id) => browser.$(css(selector, id));
const fail = (step, text) => {
  throw new Error(step.message ?? text);
};

/** Runs a list of steps. Returns { outcome, note }: the last `until` outcome and a note for the log. */
export async function runSteps(browser, steps, id) {
  let outcome = null;
  let note;
  for (const step of steps) {
    if ('tap' in step) await tap(browser, step, id);
    else if ('waitFor' in step)
      await (await find(browser, step.waitFor, id))
        .waitForDisplayed({ timeout: step.timeout ?? DEFAULT_TIMEOUT_MS })
        .catch(() => fail(step, `${step.waitFor} was not shown`));
    else if ('waitGone' in step)
      await (await find(browser, step.waitGone, id))
        .waitForDisplayed({ reverse: true, timeout: step.timeout ?? DEFAULT_TIMEOUT_MS })
        .catch(() => fail(step, `${step.waitGone} is still shown`));
    else if ('expectEnabled' in step) {
      if (!(await (await find(browser, step.expectEnabled, id)).isEnabled()))
        fail(step, `${step.expectEnabled} is not enabled`);
    } else if ('until' in step) {
      outcome = await until(browser, step, id);
      if (step.expect && outcome !== step.expect) fail(step, `ended in "${outcome}", not "${step.expect}"`);
    } else if ('pause' in step) await browser.pause(step.pause);
    else if ('search' in step) note = `${await search(browser, step.search)} runs`;
  }
  return { outcome, note };
}

async function tap(browser, step, id) {
  const element = await find(browser, step.tap, id);
  await element.click();
  // with `gone`, the tapped element must disappear; if it is still there, the tap missed
  if (step.gone)
    await element
      .waitForDisplayed({ reverse: true, timeout: step.timeout ?? GONE_TIMEOUT_MS })
      .catch(() => fail(step, `the tap on ${step.tap} did not take (it is still shown)`));
}

/** Waits until one of the outcome selectors is shown; returns its name. */
async function until(browser, step, id) {
  let outcome = null;
  await browser.waitUntil(
    async () => {
      for (const [name, selector] of Object.entries(step.until))
        if (await (await find(browser, selector, id)).isDisplayed()) {
          outcome = name;
          return true;
        }
      return false;
    },
    { timeout: step.timeout ?? DEFAULT_TIMEOUT_MS, interval: 500, timeoutMsg: step.message ?? 'no outcome was shown' },
  );
  return outcome;
}

// ---- search: steppers (a − and a + per item, and a shown value) tried one item at a time ----

function itemIds(browser, template) {
  const { prefix, suffix } = itemTemplate(template);
  return browser.execute(
    (p, s) =>
      [...document.querySelectorAll(`[data-testid^="${p}"]`)]
        .map((el) => el.getAttribute('data-testid'))
        .filter((t) => t.endsWith(s))
        .map((t) => t.slice(p.length, t.length - s.length)),
    prefix,
    suffix,
  );
}

const shownValue = (browser, selector) =>
  browser.execute((s) => document.querySelector(s)?.textContent ?? '', selector);

/** One tap on a stepper button, then wait until the shown value changed. false when it is disabled. */
async function tapStep(browser, search, id, button) {
  const element = await find(browser, search[button], id);
  if (!(await element.isEnabled())) return false;
  const valueSelector = css(search.value, id);
  const before = await shownValue(browser, valueSelector);
  await element.click();
  await browser.waitUntil(async () => (await shownValue(browser, valueSelector)) !== before, {
    timeout: VALUE_CHANGE_TIMEOUT_MS,
    timeoutMsg: `${button} on ${id} did not change the shown value`,
  });
  return true;
}

/** Item value = `steps` taps of up from the lowest. */
async function setSteps(browser, search, id, steps) {
  while (await tapStep(browser, search, id, 'down'));
  for (let k = 0; k < steps; k++) if (!(await tapStep(browser, search, id, 'up'))) return false;
  return true;
}

/** Tries attempts until one ends in `success`. Returns the number of attempts it took. */
async function search(browser, search) {
  const ids = await itemIds(browser, search.items);
  if (ids.length === 0) throw new Error(`no ${search.items} items on the screen`);
  let runs = 0;
  for (const moving of ids) {
    for (let steps = 0; steps <= search.maxSteps; steps++) {
      for (const id of ids) if (id !== moving) await setSteps(browser, search, id, 0);
      if (!(await setSteps(browser, search, moving, steps))) break;
      runs++;
      if ((await runSteps(browser, search.attempt)).outcome === search.success) return runs;
      await runSteps(browser, search.retry);
    }
  }
  throw new Error(`no attempt succeeded in ${runs} runs`);
}
