// Boots the newest-iOS simulator of the given model and prints `udid=` / `ios=` for $GITHUB_OUTPUT.
import { execFileSync } from 'node:child_process';

const model = process.argv[2] || 'iPhone 16';
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' });

const { devices } = JSON.parse(simctl('list', 'devices', 'available', '-j'));
const candidates = Object.entries(devices)
  .filter(([runtime]) => runtime.includes('.iOS-'))
  .flatMap(([runtime, list]) =>
    list
      .filter((d) => d.name === model)
      .map((d) => ({ udid: d.udid, ios: runtime.split('.iOS-')[1].replaceAll('-', '.') })),
  )
  .sort((a, b) => b.ios.localeCompare(a.ios, undefined, { numeric: true }));

const device = candidates[0];
if (!device) {
  console.error(`no available simulator named "${model}"`);
  process.exit(1);
}
simctl('boot', device.udid);
simctl('bootstatus', device.udid, '-b');
// open Safari once, so its first-launch work is done before the test's clock starts
simctl('openurl', device.udid, 'about:blank');
console.error(`booted ${model}, iOS ${device.ios}`);
console.log(`udid=${device.udid}`);
console.log(`ios=${device.ios}`);
