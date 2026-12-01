import { expect, test, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';

async function openBackup(page: Page, name: string) {
  const house = page.getByRole('group', { name, exact: true });
  await house.getByText('更多操作').click();
  await house.getByRole('button', { name: '备份与导出' }).click();
  return page.getByRole('dialog');
}

test('从房屋档案下载备份，在空白浏览器恢复照片和原话；重复恢复保留单份档案', async ({ page, browser }, testInfo) => {
  const name = '跨设备复看房';
  await page.goto('/');
  await page.getByRole('button', { name: '开始看房', exact: true }).click();
  await page.getByLabel('房源简称', { exact: true }).fill(name);
  await page.getByRole('button', { name: '建立档案' }).click();
  await page.getByRole('button', { name: '添加记录', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('记录内容').fill('水槽下方仍有水印');
  await editor.locator('input[type=file]').setInputFiles('design-systems/jujian/assets/media/flat-original.jpg');
  await expect(editor.getByRole('button', { name: /移除照片/ })).toBeVisible();
  await editor.getByRole('button', { name: '保存记录' }).click();
  await expect(page.locator('.finding-card')).toContainText('水槽下方仍有水印');
  await page.getByRole('button', { name: '房屋档案', exact: true }).click();
  const panel = await openBackup(page, name);
  const downloadEvent = page.waitForEvent('download');
  await panel.getByRole('button', { name: '下载完整备份' }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/\.jujian$/);
  const path = testInfo.outputPath('单房.jujian');
  await download.saveAs(path);

  await panel.getByRole('button', { name: '证据报告', exact: true }).click();
  const reportDownload = page.waitForEvent('download');
  await panel.getByRole('button', { name: '导出证据报告' }).click();
  const reportPath = testInfo.outputPath('只读证据.html');
  await (await reportDownload).saveAs(reportPath);
  const reader = await browser.newContext({ offline: true });
  try {
    const report = await reader.newPage();
    await report.goto(pathToFileURL(reportPath).href);
    await expect(report.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(report.getByText('水槽下方仍有水印')).toBeVisible();
    await expect.poll(() => report.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  } finally { await reader.close(); }

  const context = await browser.newContext();
  try {
    const destination = await context.newPage();
    await destination.goto(new URL('/', page.url()).href);
    await destination.getByRole('button', { name: '房屋档案', exact: true }).click();
    await expect(destination.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
    async function restore() {
      await destination.getByRole('button', { name: '恢复备份', exact: true }).click();
      const dialog = destination.getByRole('dialog');
      await dialog.getByLabel('选择 .jujian 备份文件').setInputFiles(path);
      await expect(dialog.getByText(/1 次到访 · 1 条现场记录 · 1 张照片/)).toBeVisible();
      await dialog.getByRole('button', { name: '恢复这套房屋' }).click();
      await expect(destination.getByRole('group', { name, exact: true })).toHaveCount(1);
      return dialog;
    }
    const first = await restore();
    if (await first.isVisible()) await first.getByRole('button', { name: '关闭' }).click();
    const repeat = await restore();
    await expect(destination.getByText(/这份档案已在本机|这份备份已在本机/).first()).toBeVisible();
    if (await repeat.isVisible()) await repeat.getByRole('button', { name: '关闭' }).click();
    const house = destination.getByRole('group', { name, exact: true });
    await house.locator('.archive-row').click();
    await expect(destination.locator('.finding-card')).toContainText('水槽下方仍有水印');
    await expect(destination.locator('.finding-card img')).toBeVisible();
  } finally { await context.close(); }
});
