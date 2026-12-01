import { prepareOffline } from './prepare-offline';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devices, expect, test, type BrowserContext, type Page, type TestInfo } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const fixture = 'tests/fixtures/contracts/partial.pdf';
const houseA = '模拟房 · 青庭';
const houseB = '模拟房 · 汀兰';
const promise = '房东说空调自然损坏由他维修';
const quote = '空调自然损坏由出租人维修';
const question = '空调自然损坏时谁负责维修？';
const evidence = '已对照测试合同第 3 页维修条款';

async function openHouse(page: Page, action: string, name: string) {
  await button(page, action).tap();
  await page.getByLabel('房源简称').fill(name);
  await button(page, '建立档案').tap();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function captureLayout(page: Page, info: TestInfo, name: string) {
  const widths = await page.evaluate(() => ({
    viewport: innerWidth, content: document.documentElement.scrollWidth,
    dialog: document.querySelector('dialog[open]')?.getBoundingClientRect().toJSON(),
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.viewport);
  if (widths.dialog) {
    expect(widths.dialog.left).toBeGreaterThanOrEqual(0);
    expect(widths.dialog.right).toBeLessThanOrEqual(widths.viewport);
  }
  await info.attach(name, { body: await page.screenshot({ scale: 'css' }), contentType: 'image/png' });
}

test('移动触屏仿真：限速记录、离线选 PDF 和核实、浏览器重启后跨房找回', async ({
  playwright, launchOptions, baseURL,
}, info) => {
  const profile = await mkdtemp(join(tmpdir(), 'jujian-mobile-release-'));
  const launch = () => playwright.chromium.launchPersistentContext(profile, {
    ...launchOptions, ...devices['Pixel 7'], baseURL,
  });
  let context: BrowserContext | undefined;
  try {
    context = await launch();
    let page = context.pages()[0];
    await page.goto('/');
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await prepareOffline(page, 'PDF');
    expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
    const session = await context.newCDPSession(page);
    const { product } = await session.send('Browser.getVersion');
    // Limit this page after the service worker has finished caching the production build.
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: 400, downloadThroughput: 500_000 / 8,
      uploadThroughput: 250_000 / 8, connectionType: 'cellular3g',
    });
    // This unlisted URL cannot be served by the pre-cached shell.
    const probe = () => page.evaluate(async () => {
      const start = performance.now();
      const response = await fetch('/sw.js?mobile-network-probe', { cache: 'no-store' });
      await response.arrayBuffer();
      return { ok: response.ok, ms: Math.round(performance.now() - start) };
    });
    const online = await probe();
    expect(online.ok).toBe(true);
    await openHouse(page, '开始看房', houseA);
    await page.getByRole('button', { name: /家电与维修/ }).tap();
    await button(page, '添加记录').tap();
    await button(page, '对方承诺').tap();
    await page.getByLabel('记录内容').fill(promise);
    await page.getByLabel('承诺人（选填）').fill('模拟房东');
    await captureLayout(page, info, '现场记录');
    await button(page, '保存记录').tap();
    await expect(page.locator('.finding-card')).toContainText(promise);

    await session.detach();
    await context.setOffline(true);
    await expect(probe()).rejects.toThrow(/fetch/i);
    await button(page, '核对合同').tap();
    await button(page, '选择 PDF').tap();
    const chooser = page.waitForEvent('filechooser');
    await button(page, '选择 PDF 文件').tap();
    const importing = await chooser;
    const readStart = Date.now();
    await importing.setFiles(fixture);
    await expect(page.getByText('已读取第 1、3 页（共 3 页）')).toBeVisible();
    await expect(page.getByText(/第 2 页无法读取/)).toBeVisible();
    const readMs = Date.now() - readStart;
    const reselect = button(page, '重新选择 PDF 文件');
    await expect(reselect).toBeVisible();
    await expect(page.getByText('partial.pdf', { exact: true })).toHaveCount(1);
    const acceptPages = page.getByRole('checkbox', { name: /仅核对已读取的页面/ });
    await acceptPages.tap();
    const canceled = page.waitForEvent('filechooser');
    await reselect.press('Enter');
    await (await canceled).setFiles([]);
    await expect(acceptPages).toBeChecked();
    await expect(reselect).toHaveAccessibleDescription('partial.pdf');
    const retry = page.waitForEvent('filechooser');
    await reselect.tap();
    await (await retry).setFiles(fixture);
    await expect(acceptPages).not.toBeChecked();
    await page.getByLabel('预览页码').selectOption({ label: '第 3 页' });
    await expect(page.getByLabel('提取的原文')).toHaveValue(new RegExp(quote));
    await captureLayout(page, info, 'PDF提取范围');
    await expect(button(page, '开始手动核对')).toBeDisabled();
    await acceptPages.tap();
    await button(page, '开始手动核对').tap();
    await button(page, '关联原句').tap();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('对照结论').selectOption({ label: '文字相符' });
    await dialog.getByLabel('原文位置').selectOption({ index: 1 });
    await expect(dialog.getByLabel('可选择的合同原文')).toHaveValue(new RegExp(quote));
    await dialog.getByLabel('引用原句').fill(quote);
    await dialog.getByLabel('具体问法').fill(question);
    await button(page, '保存待问').tap();
    await button(page, '标记已核实').tap();
    await dialog.getByLabel('核实依据').selectOption({ label: '合同原文' });
    await dialog.getByLabel('依据说明').fill(evidence);
    await button(page, '保存核实').tap();
    await expect(button(page, '重新打开')).toBeVisible();

    await context.close();
    context = await launch();
    await context.setOffline(true);
    page = context.pages()[0];
    const reopenStart = Date.now();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: houseA, exact: true })).toBeVisible();
    const reopenMs = Date.now() - reopenStart;
    await button(page, '核对合同').tap();
    await expect(button(page, '重新打开')).toBeVisible();
    await page.getByText('核实历史（1）', { exact: true }).tap();
    const history = page.locator('.contract-history');
    await expect(history).toContainText(evidence);
    await expect(history).toContainText('已核实 · 合同原文');
    await history.getByRole('button', { name: '定位原句', exact: true }).last().tap();
    await expect(page.getByRole('dialog').locator('mark')).toHaveText(quote);
    await expect(page.getByRole('dialog').getByLabel('原文位置').locator('option:checked')).toHaveText(/第 3 页/);
    await captureLayout(page, info, '重启后定位原句');
    await button(page, '关闭').tap();

    const archive = page.getByRole('navigation', { name: '移动端导航' }).getByRole('button', { name: '房屋档案' });
    await archive.tap();
    await openHouse(page, '新建房屋', houseB);
    await expect(page.locator('.finding-card')).toHaveCount(0);
    await button(page, '核对合同').tap();
    await expect(page.getByLabel('合同原文', { exact: true })).toBeVisible();
    await expect(page.getByLabel('合同版本')).toHaveCount(0);
    await archive.tap();
    await page.getByRole('group', { name: houseA }).getByRole('button', { name: new RegExp(houseA) }).tap();
    await page.getByRole('button', { name: /家电与维修/ }).tap();
    await expect(page.locator('.finding-card')).toContainText(promise);
    await button(page, '核对合同').tap();
    await expect(page.getByRole('heading', { name: question })).toBeVisible();
    await expect(button(page, '重新打开')).toBeVisible();
    await info.attach('运行指标', { contentType: 'application/json', body: JSON.stringify({
      product, viewport: page.viewportSize(), onlineProbeMs: online.ms, readMs, reopenMs,
    }) });
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
