/**
 * 驗證「按到最後才離開」：從外部頁面進入 App，把所有層關完之後，
 * 再按一次返回「才」離開 App。這是使用者要求的完整語意。
 *
 * 同時驗證：開啟／關閉多次之後，history 不會累積垃圾記錄
 * （關掉一層再開一層，記錄數不應該持續增加）。
 */
import { launchBrowser } from './lib/test-browser.mjs';

const URL_BASE = process.env.APP_URL ?? 'http://127.0.0.1:5173/QiMenGFun/';
const browser = await launchBrowser();
const out = [];

async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    localStorage.setItem('qimengfun.v1', JSON.stringify({
      schemaVersion: 1, persons: [],
      settings: { onboarded: true, basis: 'civil', timezone: 'Asia/Taipei', eventKind: 'general' },
    }));
  });
  const page = await ctx.newPage();
  // 先到一個「外部頁面」，模擬使用者從 A 頁面進來
  await page.goto('about:blank');
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.compass-wrap');
  await page.waitForTimeout(350);
  return { ctx, page };
}

const inApp = (page) => page.evaluate(() => !!document.querySelector('.app'));
const modalOpen = (page) => page.evaluate(() => !!document.querySelector('.modal-backdrop'));

/* ---------- A. 開彈窗 → 返回一次就關，且仍在 App ---------- */
{
  const { ctx, page } = await fresh();
  await page.locator('.info-btn').first().click();
  await page.waitForTimeout(200);
  await page.goBack({ waitUntil: 'commit' }).catch(() => {});
  await page.waitForTimeout(400);
  out.push({ name: '彈窗關閉後仍在 App', pass: (await inApp(page)) && !(await modalOpen(page)) });

  /* ---------- B. 此時再按返回，才離開 App ---------- */
  await page.goBack({ waitUntil: 'commit' }).catch(() => {});
  await page.waitForTimeout(400);
  out.push({ name: '層都關完後返回才離開', pass: !(await inApp(page)) });
  await ctx.close();
}

/* ---------- C. 反覆開關不累積記錄 ---------- */
{
  const { ctx, page } = await fresh();
  const lenStart = await page.evaluate(() => history.length);
  for (let i = 0; i < 5; i += 1) {
    await page.locator('.info-btn').first().click();
    await page.waitForTimeout(150);
    await page.locator('.modal .btn.primary').click();  // 用「知道了」關閉（App 內關閉）
    await page.waitForTimeout(250);
  }
  const lenEnd = await page.evaluate(() => history.length);
  const stillHere = await inApp(page);
  out.push({
    name: '開關 5 次不累積 history',
    pass: stillHere && lenEnd - lenStart <= 1,
    detail: { lenStart, lenEnd, delta: lenEnd - lenStart },
  });
  await ctx.close();
}

/* ---------- D. App 內關閉後，返回不會「多按一次」 ---------- */
{
  const { ctx, page } = await fresh();
  await page.locator('.info-btn').first().click();
  await page.waitForTimeout(200);
  await page.locator('.modal .btn.primary').click();      // App 內關閉
  await page.waitForTimeout(400);
  const closed = !(await modalOpen(page));
  // 現在按返回：應該直接離開 App（因為記錄已被收掉），而不是「什麼都沒發生」
  await page.goBack({ waitUntil: 'commit' }).catch(() => {});
  await page.waitForTimeout(400);
  const left = !(await inApp(page));
  out.push({ name: 'App 內關閉後不留下空記錄', pass: closed && left, detail: { closed, left } });
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(out, null, 1));
const failed = out.filter((r) => !r.pass);
if (failed.length) {
  console.error(JSON.stringify({ pass: false, failed: failed.map((f) => f.name) }));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ pass: true, total: out.length }));
}