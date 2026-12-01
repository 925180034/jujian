import { expect, test } from '@playwright/test';

test('同一浏览器的模拟档案与首次试用隔离，断网重开保留各自修改', async ({ page, context }) => {
  await page.goto('/demo.html');
  const sample = page.getByRole('group', { name: '新桥巷 201', exact: true });
  await expect(sample).toBeVisible();
  await expect(page.locator('.archive-entry')).toHaveCount(10);
  await sample.getByText('更多操作').click();
  await sample.getByRole('button', { name: '删除此房' }).click();
  await page.getByRole('button', { name: '确认永久删除' }).click();
  await expect(page.locator('.archive-entry')).toHaveCount(9);
  await page.getByRole('link', { name: '打开我的档案' }).click();
  await page.getByRole('button', { name: '开始看房', exact: true }).click();
  await page.getByLabel('房源简称').fill('我的试用房');
  await page.getByRole('button', { name: '建立档案' }).click();
  await expect(page.getByRole('heading', { name: '我的试用房', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/demo.html?from=trial');
  await expect(page.locator('.archive-entry')).toHaveCount(9);
  await expect(sample).toHaveCount(0);
  await expect(page.getByText('我的试用房', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: '打开我的档案' }).click();
  await expect(page.getByRole('heading', { name: '我的试用房', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '房屋档案', exact: true }).click();
  await expect(page.locator('.archive-entry')).toHaveCount(1);
});

test('两个标签同时首次打开演示只生成一组示例，删除最后一套后继续保留空档案', async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/demo.html'), other.goto('/demo.html')]);
  for (const tab of [page, other]) await expect(tab.locator('.archive-entry')).toHaveCount(10);
  for (let remaining = 10; remaining > 0; remaining--) {
    const first = page.locator('.archive-entry:visible').first();
    await first.getByText('更多操作').click();
    await first.getByRole('button', { name: '删除此房' }).click();
    await page.getByRole('button', { name: '确认永久删除' }).click();
    await expect(page.locator('.archive-entry')).toHaveCount(remaining - 1);
  }
  await other.reload();
  await expect(other.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
});
