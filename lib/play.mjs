// Plays the first level through the UI only, the way a new player would: try a plan, watch it, adjust.
// It knows no solution: it moves one vehicle's departure a step at a time until a run clears.

const MAX_STEPS = 16;
const RUN_TIMEOUT_MS = 45_000;

const byTestId = (browser, id) => browser.$(`[data-testid="${id}"]`);

/** The vehicle cards on the level screen, by their id ("car", "bus2", …). */
function vehicleIds(browser) {
  return browser.execute(() =>
    [...document.querySelectorAll('[data-testid^="card-"]')].map((el) =>
      el.getAttribute('data-testid').slice('card-'.length),
    ),
  );
}

function departureText(browser, id) {
  return browser.execute(
    (cardId) =>
      document.querySelector(`[data-testid="card-${cardId}"] .vtime`)?.textContent ?? '',
    id,
  );
}

/** One tap on − or +, then wait until the shown departure changed. false when the button is disabled. */
async function tapStep(browser, id, direction) {
  const button = await byTestId(browser, `${direction}-${id}`);
  if (!(await button.isEnabled())) return false;
  const before = await departureText(browser, id);
  await button.click();
  await browser.waitUntil(async () => (await departureText(browser, id)) !== before, {
    timeout: 5000,
    timeoutMsg: `${direction} on ${id} did not change the departure`,
  });
  return true;
}

/** Departure of one vehicle = `steps` taps of + from zero. */
async function setDeparture(browser, id, steps) {
  while (await tapStep(browser, id, 'minus'));
  for (let k = 0; k < steps; k++) if (!(await tapStep(browser, id, 'plus'))) return false;
  return true;
}

/** Runs the plan and waits for its outcome: 'clear' or 'crash'. */
async function runPlan(browser) {
  const run = await byTestId(browser, 'run');
  await run.click();
  // a run hides the Run button at once; if it is still there, the tap missed
  await run.waitForDisplayed({ reverse: true, timeout: 5000 }).catch(() => {
    throw new Error('the tap on Run did not start the run (it is still shown)');
  });
  let outcome = null;
  await browser.waitUntil(
    async () => {
      if (await (await byTestId(browser, 'clear-sheet')).isDisplayed()) outcome = 'clear';
      else if (await (await byTestId(browser, 'crash-sheet')).isDisplayed()) outcome = 'crash';
      return outcome !== null;
    },
    { timeout: RUN_TIMEOUT_MS, interval: 500, timeoutMsg: 'the run never ended' },
  );
  return outcome;
}

async function adjust(browser) {
  await (await byTestId(browser, 'adjust')).click();
  await (await byTestId(browser, 'run')).waitForDisplayed({ timeout: 10_000 });
}

/** From the level screen: tries plans until one clears. Returns the number of runs it took. */
export async function clearLevel(browser) {
  await (await byTestId(browser, 'run')).waitForDisplayed({ timeout: 15_000 });
  const ids = await vehicleIds(browser);
  if (ids.length === 0) throw new Error('no vehicle cards on the level screen');
  let runs = 0;
  for (const moving of ids) {
    for (let steps = 0; steps <= MAX_STEPS; steps++) {
      for (const id of ids) if (id !== moving) await setDeparture(browser, id, 0);
      if (!(await setDeparture(browser, moving, steps))) break;
      runs++;
      if ((await runPlan(browser)) === 'clear') return runs;
      await adjust(browser);
    }
  }
  throw new Error(`no plan cleared the level in ${runs} runs`);
}
