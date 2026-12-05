/**
 * 傾角下的點擊準確性（3D transform 會改變 hit-testing 路徑）。
 *
 * 在盤面八個方位、兩個半徑（八門環與刻度環）共 16 個點，用真實滑鼠點擊，
 * 每個點都必須選到宮位（焦點卡標題由「正對」變「已選」）。
 * 這條測試是為了防止日後調整傾角或環半徑時，點擊區域與視覺位置錯開。
 */
import { launchBrowser } from './lib/test-browser.mjs';

const URL_BASE = process.env.APP_URL ?? 'http://127.0.0.1:5173/QiMenGFun/';

const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => {
  localStorage.setItem('qimengfun.v1', JSON.stringify({
    schemaVersion: 1, persons: [],
    settings: { onboarded: true, basis: 'civil', timezone: 'Asia/Taipei', eventKind: 'general' },
  }));
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(URL_BASE, { waitUntil: 'networkidle' });
await page.waitForSelector('.compass-wrap');
await page.waitForTimeout(500);

const probes = await page.evaluate(() => {
  const svg = document.querySelector('.compass-wrap svg');
  const ctm = svg.getScreenCTM();
  const out = [];
  // 178＝八門環，225＝刻度環內側；兩個半徑都測，確保整塊扇區都可點
  for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
    for (const r of [178, 225]) {
      const rad = (deg * Math.PI) / 180;
      const p = new DOMPoint(250 + r * Math.sin(rad), 250 - r * Math.cos(rad)).matrixTransform(ctm);
      out.push({ deg, r, x: p.x, y: p.y });
    }
  }
  return out;
});

const results = [];
for (const p of probes) {
  // 先取消目前的選取，讓每次點擊都是從「未選」開始
  await page.evaluate(() => {
    const cur = document.querySelector('.dial-sector[stroke-width="1.4"]');
    if (cur) cur.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(100);
  const title = await page.evaluate(() => (document.querySelector('.focus-title')?.textContent ?? '').trim());
  const degShown = Number((title.match(/(\d+)°/) ?? [])[1] ?? NaN);
  results.push({ ...p, title, hit: title.includes('已選'), degMatches: degShown === p.deg });
}

await browser.close();
const misses = results.filter((r) => !r.hit);
const wrongDir = results.filter((r) => r.hit && !r.degMatches);
const report = { total: results.length, misses: misses.length, wrongDir: wrongDir.length, errors: errors.length };
console.log(JSON.stringify({ ...report, missesDetail: misses, wrongDetail: wrongDir.slice(0, 4) }, null, 1));
if (misses.length || wrongDir.length || errors.length) {
  console.error(JSON.stringify({ pass: false, ...report }));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ pass: true }));
}