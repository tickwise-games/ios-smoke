// "Offline" for the simulator only: the runner keeps its own connection to GitHub, but packets to the
// game's host are dropped (the simulator shares the Mac's network stack, so pf applies to Safari too).
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { writeFileSync } from 'node:fs';

const sudo = (...args) => execFileSync('sudo', args, { stdio: ['ignore', 'ignore', 'pipe'] });

export async function cutOffHost(url) {
  const host = new URL(url).hostname;
  const addresses = (await lookup(host, { all: true })).map((a) => a.address);
  const v4 = addresses.filter((a) => !a.includes(':'));
  const v6 = addresses.filter((a) => a.includes(':'));
  const rules = [
    v4.length ? `block drop out quick inet from any to { ${v4.join(', ')} }` : '',
    v6.length ? `block drop out quick inet6 from any to { ${v6.join(', ')} }` : '',
  ].join('\n');
  writeFileSync('/tmp/ios-smoke.pf', `${rules}\n`);
  sudo('pfctl', '-f', '/tmp/ios-smoke.pf');
  try {
    sudo('pfctl', '-E');
  } catch {
    // pfctl -E fails when pf is already enabled; the rules above are loaded either way
  }
  // kill open connections, so keep-alive sockets cannot carry on
  for (const address of addresses) sudo('pfctl', '-k', '0.0.0.0/0', '-k', address);
  // and no new lookups either
  sudo('sh', '-c', `printf '0.0.0.0 ${host}\\n:: ${host}\\n' >> /etc/hosts`);
  sudo('dscacheutil', '-flushcache');
  sudo('killall', '-HUP', 'mDNSResponder');
  return addresses.length;
}
