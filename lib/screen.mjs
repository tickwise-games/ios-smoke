// What a player would see: screenshots that are not blank, and no button under the notch or home bar.
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const SHOTS = 'shots';

/** Saves a screenshot and fails when it is (nearly) one flat colour: a blank or crashed page. */
export async function checkScreenshot(browser, name) {
  const base64 = await browser.takeScreenshot();
  mkdirSync(SHOTS, { recursive: true });
  const bytes = Buffer.from(base64, 'base64');
  writeFileSync(`${SHOTS}/${name}.png`, bytes);
  const png = PNG.sync.read(bytes);
  const counts = new Map();
  let samples = 0;
  for (let y = 0; y < png.height; y += 8)
    for (let x = 0; x < png.width; x += 8) {
      const i = (y * png.width + x) * 4;
      // 5-bit colour buckets: anti-aliasing noise does not count as content
      const key = (png.data[i] >> 3) * 1024 + (png.data[i + 1] >> 3) * 32 + (png.data[i + 2] >> 3);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      samples++;
    }
  const dominant = Math.max(...counts.values()) / samples;
  if (counts.size < 12 || dominant > 0.9)
    throw new Error(`${name}: looks blank (${counts.size} colours, ${Math.round(dominant * 100)}% one colour)`);
}

/**
 * Every visible tappable element lies inside the safe area. Horizontally always (landscape notch);
 * vertically only inside fixed/sticky bars, because scrolled content may pass under the bars.
 */
export async function checkSafeArea(browser, label) {
  const report = await browser.execute(() => {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;padding:' +
      'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
    const cs = getComputedStyle(probe);
    const inset = {
      top: parseFloat(cs.paddingTop),
      right: parseFloat(cs.paddingRight),
      bottom: parseFloat(cs.paddingBottom),
      left: parseFloat(cs.paddingLeft),
    };
    probe.remove();
    const isPinned = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const p = getComputedStyle(n).position;
        if (p === 'fixed' || p === 'sticky') return true;
      }
      return false;
    };
    const w = innerWidth;
    const h = innerHeight;
    const bad = [];
    for (const el of document.querySelectorAll('button, a[href], input, [role="button"]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.bottom < 0 || r.top > h) continue; // scrolled out of view
      const sideways = r.left < inset.left - 1 || r.right > w - inset.right + 1;
      const vertical = isPinned(el) && (r.top < inset.top - 1 || r.bottom > h - inset.bottom + 1);
      if (sideways || vertical)
        bad.push(`${el.getAttribute('data-testid') ?? el.tagName.toLowerCase()} at ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`);
    }
    return { inset, size: `${w}×${h}`, bad };
  });
  const insets = Object.values(report.inset).map((v) => Math.round(v)).join('/');
  console.log(`  ${label}: viewport ${report.size}, safe-area insets t/r/b/l ${insets}`);
  if (report.bad.length) throw new Error(`${label}: outside the safe area: ${report.bad.join('; ')}`);
}
