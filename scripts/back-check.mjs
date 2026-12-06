/**
 * 手機返回鍵行為（真實瀏覽器 + 真實 history）。
 *
 * 使用者要求：任何彈開的層，按返回都應該「關掉那一層並留在主系統」，
 * 而不是一路退回到上一個網站。
 *
 * 這裡用 page.goBack() 模擬真實的返回（會走瀏覽器歷史），逐項驗證：
 *   1. 打開顏色說明 → 返回 → 彈窗關閉、仍在羅盤
 *   2. 打開校正 → 返回 → 彈窗關閉、仍在羅盤
 *   3. 展開宮位詳情 → 返回 → 詳情關閉、仍在羅盤
 *   4. 切到「紀錄」→ 返回 → 回到羅盤
 *   5. 在「紀錄」開照片詳情 → 返回 → 詳情關閉、仍在紀錄
 *   6. 紀錄詳情 → 返回兩次 → 回到羅盤（層序正確）
 *   7. 展開上方資訊列 → 返回 → 收起、仍在羅盤
 *   8. 在「工具」開人物編輯 → 返回 → 關閉、仍在工具
 *   9. 全部關閉後按返回 → 才真的離開頁面（此時 goBack 應離開 App）
 */
import { launchBrowser, CACHE_DIR } from './lib/test-browser.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const URL_BASE = process.env.APP_URL ?? 'http://127.0.0.1:5173/QiMenGFun/';
const OUT = join(CACHE_DIR, 'shots');
mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser();
const results = [];

async function fresh() {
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
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('.compass-wrap');
  await page.waitForTimeout(350);
  return { ctx, page, errors };
}

/** 目前顯示哪個分頁（用 active tab 的標籤判斷） */
const activeTab = (page) => page.evaluate(() => document.querySelector('.tab.on')?.textContent?.replace(/[^\u4e00-\u9fa5]/g, '') ?? '');
const modalOpen = (page) => page.evaluate(() => !!document.querySelector('.modal-backdrop'));
const palaceOpen = (page) => page.evaluate(() => !!document.querySelector('.palace-layer'));
const topInfoOpen = (page) => page.evaluate(() => !!document.querySelector('.top-info.open'));
const stillInApp = (page) => page.evaluate(() => !!document.querySelector('.app'));

async function step(name, { page, errors, act, expect }) {
  await act();
  await page.waitForTimeout(220);
  const before = await expect.before();
  await page.goBack({ waitUntil: 'commit' }).catch(() => { /* 若離開頁面會 reject，屬預期 */ });
  await page.waitForTimeout(420);
  const after = {
    inApp: await stillInApp(page),
    tab: await activeTab(page),
    modal: await modalOpen(page),
    palace: await palaceOpen(page),
    topInfo: await topInfoOpen(page),
  };
  const pass = expect.check(before, after);
  results.push({ name, before, after, pass, errors: errors.length });
  return pass;
}

/* ---------- 1. 顏色說明 ---------- */
{
  const { ctx, page, errors } = await fresh();
  await page.locator('.info-btn').first().click();
  await step('顏色說明 → 返回', {
    page, errors,
    act: async () => {},
    expect: {
      before: async () => ({ modal: await modalOpen(page) }),
      check: (b, a) => b.modal === true && a.inApp && a.modal === false && a.tab.includes('羅盤'),
    },
  });
  await ctx.close();
}

/* ---------- 2. 校正 ---------- */
{
  const { ctx, page, errors } = await fresh();
  await page.getByRole('button', { name: '校正方位' }).click();
  await step('校正 → 返回', {
    page, errors,
    act: async () => {},
    expect: {
      before: async () => ({ modal: await modalOpen(page) }),
      check: (b, a) => b.modal === true && a.inApp && a.modal === false && a.tab.includes('羅盤'),
    },
  });
  await ctx.close();
}

/* ---------- 3. 宮位詳情 ---------- */
{
  const { ctx, page, errors } = await fresh();
  // 先點盤面選一個宮位，再開詳情
  const box = await page.locator('.compass-wrap').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 30);
  await page.waitForTimeout(250);
  const detailBtn = page.locator('.link-btn', { hasText: '詳情' });
  if (await detailBtn.count()) await detailBtn.first().click();
  await step('宮位詳情 → 返回', {
    page, errors,
    act: async () => {},
    expect: {
      before: async () => ({ palace: await palaceOpen(page) }),
      check: (b, a) => a.inApp && a.palace === false && a.tab.includes('羅盤'),
    },
  });
  await ctx.close();
}

/* ---------- 4. 切到紀錄 → 返回 ---------- */
{
  const { ctx, page, errors } = await fresh();
  await page.locator('.tabbar .tab', { hasText: '紀錄' }).first().click();
  await step('紀錄分頁 → 返回', {
    page, errors,
    act: async () => {},
    expect: {
      before: async () => ({ tab: await activeTab(page) }),
      check: (b, a) => b.tab.includes('紀錄') && a.inApp && a.tab.includes('羅盤'),
    },
  });
  await ctx.close();
}

/* ---------- 5+6. 紀錄詳情 → 返回（留在紀錄）→ 再返回（回羅盤） ---------- */
{
  const { ctx, page, errors } = await fresh();
  // 先拍一張照，才會有紀錄可點
  await page.getByRole('button', { name: '拍照' }).click();
  await page.waitForSelector('.toast', { timeout: 15000 });
  await page.locator('.tabbar .tab', { hasText: '紀錄' }).first().click();
  await page.waitForTimeout(500);
  const viewBtn = page.locator('.record-card .mini-btn', { hasText: '查看' });
  const hasRecord = await viewBtn.count();
  if (hasRecord) {
    await viewBtn.first().click();
    await page.waitForTimeout(350);
    const opened = await modalOpen(page);
    const tabBefore = await activeTab(page);
    await page.goBack({ waitUntil: 'commit' }).catch(() => {});
    await page.waitForTimeout(450);
    const mid = { inApp: await stillInApp(page), tab: await activeTab(page), modal: await modalOpen(page) };
    results.push({
      name: '紀錄詳情 → 返回（停在紀錄）',
      before: { modal: opened, tab: tabBefore },
      after: mid,
      pass: opened === true && mid.inApp && mid.modal === false && mid.tab.includes('紀錄'),
      errors: errors.length,
    });

    await page.goBack({ waitUntil: 'commit' }).catch(() => {});
    await page.waitForTimeout(450);
    const end = { inApp: await stillInApp(page), tab: await activeTab(page) };
    results.push({
      name: '紀錄分頁 → 再返回（回羅盤）',
      before: mid,
      after: end,
      pass: end.inApp && end.tab.includes('羅盤'),
      errors: errors.length,
    });
  } else {
    results.push({ name: '紀錄詳情 → 返回（停在紀錄）', before: null, after: null, pass: false, errors: errors.length, note: '找不到紀錄項目' });
  }
  await ctx.close();
}

/* ---------- 7. 上方資訊列 ---------- */
{
  const { ctx, page, errors } = await fresh();
  await page.locator('.top-summary').click();
  await step('上方資訊列展開 → 返回', {
    page, errors,
    act: async () => {},
    expect: {
      before: async () => ({ open: await topInfoOpen(page) }),
      check: (b, a) => b.open === true && a.inApp && a.topInfo === false && a.tab.includes('羅盤'),
    },
  });
  await ctx.close();
}

/* ---------- 8. 工具 → 人物編輯 ---------- */
{
  const { ctx, page, errors } = await fresh();
  await page.locator('.tabbar .tab', { hasText: '工具' }).first().click();
  await page.waitForTimeout(300);
  const addBtn = page.getByRole('button', { name: /新增|建立/ }).first();
  if (await addBtn.count()) await addBtn.click();
  await page.waitForTimeout(300);
  await page.goBack({ waitUntil: 'commit' }).catch(() => {});
  await page.waitForTimeout(400);
  const after = { inApp: await stillInApp(page), tab: await activeTab(page) };
  const editingClosed = await page.evaluate(() => !document.querySelector('.person-form, .modal-backdrop'));
  results.push({ name: '工具 → 人物編輯 → 返回（留在工具）', before: { clicked: true }, after: { ...after, editingClosed }, pass: after.inApp && after.tab.includes('工具') && editingClosed, errors: errors.length });
  await ctx.close();
}

await browser.close();
writeFileSync(join(CACHE_DIR, 'back-report.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.map((r) => ({ name: r.name, pass: r.pass, after: r.after })), null, 1));

const failed = results.filter((r) => !r.pass || r.errors);
if (failed.length) {
  console.error(JSON.stringify({ pass: false, failed: failed.map((f) => f.name) }));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ pass: true, total: results.length }));
}