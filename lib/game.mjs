// A game's step file: games/<id>.json, where <id> is the first 16 hex digits of sha256(game name), so this
// public repo never names a game. It holds selectors and taps only: no game code, no level data, no answers.
// The format is described in README.md; validate() below is its exact definition.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const GAMES_DIR = fileURLToPath(new URL('../games/', import.meta.url));

/** The file id of a game name (the name the SMOKE_URL_<GAME> secret uses): 16 hex digits of its sha256. */
export function gameId(name) {
  return createHash('sha256').update(name.trim().toLowerCase()).digest('hex').slice(0, 16);
}

const ID = /^[0-9a-f]{16}$/;
// "@card-{id} .vtime" → items' {id} placeholder, testid shorthand, then plain CSS
const ITEM_TEMPLATE = /^@([\w-]*)\{id\}([\w-]*)$/;

/** Reads and validates games/<id>.json; throws with every problem found. */
export function loadGame(id) {
  if (!ID.test(id)) throw new Error('the game id must be 16 lowercase hex digits');
  let game;
  try {
    game = JSON.parse(readFileSync(`${GAMES_DIR}${id}.json`, 'utf8'));
  } catch (error) {
    throw new Error(`games/${id}.json: ${error.code === 'ENOENT' ? 'no such step file' : error.message}`);
  }
  const problems = validate(game);
  if (problems.length) throw new Error(`games/${id}.json:\n  ${problems.join('\n  ')}`);
  return game;
}

const TOP = {
  $comment: 'string?',
  home: 'selector',
  fullMode: 'selector?',
  updatePrompt: 'selector?',
  offlineProbe: 'path?',
  openLevel: 'steps',
  playLevel: 'steps',
  afterReload: 'steps?',
};
const STEP = {
  tap: { tap: 'selector', gone: 'boolean?', timeout: 'ms?', message: 'string?' },
  waitFor: { waitFor: 'selector', timeout: 'ms?', message: 'string?' },
  waitGone: { waitGone: 'selector', timeout: 'ms?', message: 'string?' },
  expectEnabled: { expectEnabled: 'selector', message: 'string?' },
  until: { until: 'outcomes', expect: 'string?', timeout: 'ms?', message: 'string?' },
  pause: { pause: 'ms' },
  search: { search: 'search' },
};
const SEARCH = {
  items: 'itemTemplate',
  value: 'selector',
  down: 'selector',
  up: 'selector',
  maxSteps: 'ms',
  attempt: 'steps',
  success: 'string',
  retry: 'steps',
};

export function validate(game) {
  const problems = [];
  checkObject(game, TOP, '', problems);
  return problems;
}

function checkObject(value, shape, path, problems) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    problems.push(`${path || 'the file'}: must be an object`);
    return;
  }
  for (const key of Object.keys(value))
    if (!(key in shape)) problems.push(`${path}${key}: unknown key (allowed: ${Object.keys(shape).join(', ')})`);
  for (const [key, type] of Object.entries(shape)) {
    const optional = type.endsWith('?');
    if (value[key] === undefined) {
      if (!optional) problems.push(`${path}${key}: missing`);
      continue;
    }
    checkValue(value[key], type.replace(/\?$/, ''), `${path}${key}`, problems);
  }
}

function checkValue(value, type, path, problems) {
  const fail = (what) => problems.push(`${path}: ${what}`);
  switch (type) {
    case 'string':
    case 'selector':
      if (typeof value !== 'string' || value.trim() === '') fail('must be a non-empty string');
      break;
    case 'path':
      if (typeof value !== 'string' || !value.startsWith('/')) fail('must be a same-origin path starting with /');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') fail('must be true or false');
      break;
    case 'ms':
      if (!Number.isInteger(value) || value < 0) fail('must be a whole number ≥ 0');
      break;
    case 'itemTemplate':
      if (typeof value !== 'string' || !ITEM_TEMPLATE.test(value))
        fail('must look like "@prefix-{id}" (a data-testid with one {id} placeholder)');
      break;
    case 'outcomes':
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length === 0)
        fail('must map outcome names to selectors');
      else for (const [k, v] of Object.entries(value)) checkValue(v, 'selector', `${path}.${k}`, problems);
      break;
    case 'search':
      checkObject(value, SEARCH, `${path}.`, problems);
      break;
    case 'steps':
      if (!Array.isArray(value) || value.length === 0) {
        fail('must be a non-empty list of steps');
        break;
      }
      value.forEach((step, i) => {
        const at = `${path}[${i}]`;
        const kind = step && typeof step === 'object' ? Object.keys(STEP).find((k) => k in step) : undefined;
        if (!kind) problems.push(`${at}: a step needs one of ${Object.keys(STEP).join(', ')}`);
        else checkObject(step, STEP[kind], `${at}.`, problems);
      });
      break;
    default:
      fail(`unknown type ${type}`);
  }
}

/** Selector shorthand: "@name" is [data-testid="name"]; "{id}" is the current search item. */
export function css(selector, id) {
  const withId = id === undefined ? selector : selector.replaceAll('{id}', id);
  return withId.replace(/(^|[\s>+~,(])@([\w-]+)/g, '$1[data-testid="$2"]');
}

/** For a search's items template "@card-{id}": the testid prefix and suffix around {id}. */
export function itemTemplate(template) {
  const [, prefix, suffix] = template.match(ITEM_TEMPLATE);
  return { prefix, suffix };
}
