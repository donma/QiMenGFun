/**
 * 盤面視覺層驗證：光柱／掃描／光塵存在、會在正常模式下動、在減少動態時停止，
 * 以及傾角存在但不至於把盤面裁掉。
 *
 * 這些都是「裝飾」層：它們不得影響方位語意，也不得遮住文字。
 * 所以同時驗證：裝飾層都在 .dial-rot 之外（不隨羅盤轉動），而且 pointer-events 為 none。
 */
import { launchBrowser, CACHE_DIR } from './lib/test-browser.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const URL_BASE = process.env.APP_URL ?? 'http://127.0.0.1:5173/QiMenGFun/';
const OUT = join(CACHE_DIR, 'shots');
mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser();
const results = [];

/** 讀掃描層目前的旋轉角 */
const sweepAngle = (page) => page.evaluate(() => {
  const el = document.querySelector('.dial-sweep');
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
  return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI * 10) / 10;
});

for (const variant of [
  { id: 'normal', settings: {} },
  { id: 'still', settings: { reducedMotion: true } },
]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((s) => {
    localStorage.setItem('qimengfun.v1', JSON.stringify({
      schemaVersion: 1, persons: [],
      settings: { onboarded: true, basis: 'civil', timezone: 'Asia/Taipei', eventKind: 'general', ...s },
    }));
  }, variant.settings);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.compass-wrap');
  await page.waitForTimeout(600);

  const layers = await page.evaluate(() => {
    const q = (sel) => document.querySelectorAll(sel).length;
    const sweep = document.querySelector('.dial-sweep');
    const beams = document.querySelector('.dial-beams');
    const motes = document.querySelector('.dial-motes');
    return {
      beams: q('.dial-beams line'),
      sweepFan: q('.dial-sweep path'),
      sweepEdge: q('.dial-sweep line'),
      motes: q('.dial-motes circle'),
      // 裝飾層不得在 .dial-rot 內（避免跟著羅盤轉、造成方位誤解）
      outsideRot: !sweep?.closest('.dial-rot') && !beams?.closest('.dial-rot') && !motes?.closest('.dial-rot'),
      pointerNone: [sweep, beams, motes].every((el) => el && getComputedStyle(el).pointerEvents === 'none'),
      ariaHidden: [sweep, motes].every((el) => el && el.getAttribute('aria-hidden') === 'true'),
    };
  });

  const a1 = await sweepAngle(page);
  await page.waitForTimeout(900);
  const a2 = await sweepAngle(page);
  const moved = Math.abs(a2 - a1) > 0.5;

  const anim = await page.evaluate(() => ({
    stillClass: document.querySelector('.dial').classList.contains('still'),
    sweep: getComputedStyle(document.querySelector('.dial-sweep')).animationName,
    beams: getComputedStyle(document.querySelector('.dial-beams')).animationName,
    mote: getComputedStyle(document.querySelector('.dial-motes circle')).animationName,
  }));

  // 傾角存在，且盤面完整在視窗內
  const geom = await page.evaluate(() => {
    const wrap = document.querySelector('.compass-wrap');
    const cs = getComputedStyle(wrap);
    const m = new DOMMatrixReadOnly(cs.transform);
    const rim = wrap.querySelector('circle[stroke-width="1.15"]').getBoundingClientRect();
    return {
      tiltDeg: Math.round((Math.asin(Math.min(1, Math.abs(m.m23 || 0))) * 180) / Math.PI * 10) / 10,
      hasPerspective: cs.transform.includes('matrix3d'),
      rimTop: Math.round(rim.top), rimBottom: Math.round(rim.bottom),
      rimLeft: Math.round(rim.left), rimRight: Math.round(rim.right),
      vw: innerWidth, vh: innerHeight,
    };
  });
  const inViewport = geom.rimTop >= -2 && geom.rimBottom <= geom.vh + 2 && geom.rimLeft >= -2 && geom.rimRight <= geom.vw + 2;

  await page.screenshot({ path: join(OUT, `fx-${variant.id}.png`) });
  results.push({ id: variant.id, layers, moved, anim, geom, inViewport, errors });
  await ctx.close();
}
await browser.close();

writeFileSync(join(CACHE_DIR, 'fx-report.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.map((r) => ({
  id: r.id,
  layers: r.layers,
  animated: r.moved,
  stillClass: r.anim.stillClass,
  sweepAnim: r.anim.sweep,
  tilt: r.geom.tiltDeg,
  inViewport: r.inViewport,
  errors: r.errors.length,
})), null, 2));

const normal = results.find((r) => r.id === 'normal');
const still = results.find((r) => r.id === 'still');
const fail = [];
if (!normal || !still) fail.push('缺少測試變體');
if (normal && (!normal.layers.beams || !normal.layers.sweepFan || !normal.layers.motes)) fail.push('裝飾層缺少元素');
if (normal && !normal.layers.outsideRot) fail.push('裝飾層不應在 .dial-rot 內');
if (normal && !normal.layers.pointerNone) fail.push('裝飾層應為 pointer-events:none');
if (normal && !normal.layers.ariaHidden) fail.push('裝飾層應 aria-hidden');
if (normal && !normal.moved) fail.push('正常模式下掃描光束未轉動');
if (still && still.moved) fail.push('減少動態模式下掃描光束仍在轉動');
if (still && !still.anim.stillClass) fail.push('減少動態模式下缺少 .still');
if (still && still.anim.sweep !== 'none') fail.push('減少動態模式下掃描動畫未停止');
if (normal && !normal.geom.hasPerspective) fail.push('盤面缺少透視 transform');
if (normal && normal.geom.tiltDeg < 15) fail.push(`傾角過小：${normal?.geom.tiltDeg}`);
if (normal && normal.geom.tiltDeg > 30) fail.push(`傾角過大：${normal?.geom.tiltDeg}`);
if (results.some((r) => !r.inViewport)) fail.push('盤面被裁切');
if (results.some((r) => r.errors.length)) fail.push('有 console/page 錯誤');

if (fail.length) {
  console.error(JSON.stringify({ pass: false, reasons: fail }, null, 2));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ pass: true }));
}