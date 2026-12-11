// npm run game-file -- <game>   prints the step file of a game name (games/<id>.json); run it locally only
// npm run check-games [-- <id>] validates every step file, and with an id also requires that one to exist
import { readdirSync } from 'node:fs';
import { GAMES_DIR, gameId, loadGame } from './game.mjs';

const [command, arg] = process.argv.slice(2);

if (command === 'name') {
  if (!arg) throw new Error('usage: npm run game-file -- <game>');
  console.log(`games/${gameId(arg)}.json`);
} else if (command === 'check') {
  const ids = readdirSync(GAMES_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length));
  if (arg && !ids.includes(arg)) {
    console.error(`no step file games/${arg}.json for this game (npm run game-file -- <game> names it)`);
    process.exit(1);
  }
  let bad = 0;
  for (const id of ids)
    try {
      loadGame(id);
      console.log(`ok   games/${id}.json`);
    } catch (error) {
      bad++;
      console.error(`FAIL ${error.message}`);
    }
  if (bad) process.exit(1);
} else {
  console.error('usage: node lib/gameFile.mjs name <game> | check [id]');
  process.exit(2);
}
