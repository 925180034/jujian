import { expect, test, type Page } from '@playwright/test';

async function createHouse(page: Page, name: string, first = false) {
  await page.getByRole('button', { name: first ? '开始看房' : '新建房屋', exact: true }).first().click();
  const entry = page.getByRole('dialog');
  await entry.getByLabel('房源简称', { exact: true }).fill(name);
  await entry.getByRole('button', { name: '建立档案', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function writeNote(page: Page, text: string, promise = false) {
  await page.getByRole('button', { name: '添加记录', exact: true }).click();
  const editor = page.getByRole('dialog');
  if (promise) {
    await editor.getByRole('button', { name: '对方承诺', exact: true }).click();
    await editor.getByLabel('承诺人（选填）').fill('房东');
  }
  await editor.getByLabel('记录内容').fill(text);
  await editor.getByRole('button', { name: '保存记录', exact: true }).click();
  await expect(page.locator('.finding-card').filter({ hasText: text })).toBeVisible();
}

test('首次建档、分开记录观察和承诺、离线恢复并按房屋隔离', async ({ page, context }) => {
  await page.goto('/');
  await createHouse(page, '桂花里 402', true);
  await expect(page.locator('.check-row')).toHaveCount(4);
  await page.locator('.check-row').filter({ hasText: '家电与维修' }).click();
  await writeNote(page, '制冷正常');
  await writeNote(page, '自然损坏由房东修', true);
  await expect(page.locator('.finding-card').filter({ hasText: '自然损坏由房东修' })).toContainText('房东');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.finding-card')).toHaveCount(2);
  await createHouse(page, '松荫路 203');
  await expect(page.locator('.finding-card')).toHaveCount(0);
  await page.getByRole('button', { name: '切换房屋', exact: true }).click();
  await page.getByRole('button', { name: /桂花里 402/ }).click();
  await page.locator('.check-row').filter({ hasText: '家电与维修' }).click();
  await expect(page.locator('.finding-card').filter({ hasText: '自然损坏由房东修' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('两个标签页编辑同一条记录时保留冲突输入和先保存的内容', async ({ page, context }) => {
  await page.goto('/');
  await createHouse(page, '向阳里', true);
  await writeNote(page, '墙角有水迹');
  const second = await context.newPage();
  await second.goto('/');
  await second.getByRole('button', { name: '编辑记录', exact: true }).click();
  await second.getByLabel('记录内容').fill('第二次到场仍有水迹');
  await page.getByRole('button', { name: '编辑记录', exact: true }).click();
  await page.getByLabel('记录内容').fill('房东已安排检查');
  await page.getByRole('button', { name: '保存记录', exact: true }).click();
  await expect(page.locator('.finding-card')).toContainText('房东已安排检查');
  await second.getByRole('button', { name: '保存记录', exact: true }).click();
  await expect(second.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(second.getByLabel('记录内容')).toHaveValue('第二次到场仍有水迹');
});

test('带照片保存失败后可保留文字、移除照片并重试', async ({ page }) => {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, ...args) {
      if (value?.photo instanceof Blob) throw new DOMException('测试空间不足', 'QuotaExceededError');
      return original.call(this, value, ...args);
    };
  });
  await page.goto('/');
  await createHouse(page, '测试房', true);
  await page.getByRole('button', { name: '添加记录', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('记录内容').fill('墙上有一块水印');
  await editor.locator('input[type=file]').setInputFiles('design-systems/jujian/assets/media/flat-original.jpg');
  const remove = editor.getByRole('button', { name: /移除照片|移除图片|删除照片/ });
  await expect(remove).toBeVisible();
  await editor.getByRole('button', { name: '保存记录', exact: true }).click();
  await expect(editor.getByRole('alert')).toBeVisible();
  await expect(editor.getByLabel('记录内容')).toHaveValue('墙上有一块水印');
  await remove.click();
  await editor.getByRole('button', { name: /保存记录|重试保存/ }).click();
  await expect(page.locator('.finding-card')).toHaveCount(1);
  await expect(page.locator('.finding-card')).toContainText('墙上有一块水印');
});

test('误关页面后能在同一套房继续填写刚才的文字', async ({ page, context }) => {
  await page.goto('/');
  await createHouse(page, '草稿房', true);
  await page.getByRole('button', { name: '添加记录', exact: true }).click();
  await page.getByLabel('记录内容').fill('窗台背面有水印');
  await page.getByLabel('记录内容').blur();
  await page.close();
  const next = await context.newPage();
  await next.goto('/');
  const editor = next.getByRole('dialog');
  if (!(await editor.count())) {
    await next.getByRole('button', { name: '添加记录', exact: true }).click();
  }
  const recover = editor.getByRole('button', { name: /恢复草稿/ });
  if (await recover.isVisible()) await recover.click();
  await expect(next.getByLabel('记录内容')).toHaveValue('窗台背面有水印');
});

test('提交后页面中断，重开直达已建房屋且不重复建档', async ({ page }) => {
  await page.goto('/');
  await createHouse(page, '第一套', true);
  await page.getByRole('button', { name: '新建房屋', exact: true }).click();
  await page.getByLabel('房源简称').fill('第二套');
  // Interrupt the first read for display, after the create transaction has committed.
  await page.evaluate(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'houses') {
        IDBObjectStore.prototype.getAll = getAll;
        location.reload();
      }
      return getAll.apply(this, args);
    };
  });
  await page.getByRole('button', { name: '建立档案', exact: true }).click();
  await expect(page.getByRole('heading', { name: '第二套', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '切换房屋', exact: true }).click();
  await expect(page.locator('.archive-row')).toHaveCount(2);
});

test('自定义检查项可以标为待复看，并找回随记录保存的照片', async ({ page }) => {
  await page.goto('/');
  await createHouse(page, '河边公寓', true);
  await page.getByRole('button', { name: '添加检查项', exact: true }).click();
  await page.getByLabel('检查项名称').fill('窗台宽度');
  await page.getByRole('button', { name: '保存检查项', exact: true }).click();
  const detail = page.locator('.check-detail');
  await expect(detail.getByRole('heading', { name: '窗台宽度' })).toBeVisible();
  await detail.getByRole('button', { name: '待复看', exact: true }).click();
  await expect(detail.getByRole('button', { name: '待复看', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await detail.getByRole('button', { name: '添加记录', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('记录内容').fill('下次带卷尺');
  await editor.locator('input[type=file]').setInputFiles('design-systems/jujian/assets/media/flat-original.jpg');
  await expect(editor.getByRole('button', { name: '移除照片' })).toBeVisible();
  await editor.getByRole('button', { name: '保存记录' }).click();
  await expect(detail.locator('.finding-card img')).toBeVisible();
  await page.reload();
  const image = detail.locator('.finding-card img');
  await expect(image).toBeVisible();
  const info = await image.evaluate(async element => {
    const photo = element as HTMLImageElement;
    const blob = await (await fetch(photo.src)).blob();
    await photo.decode();
    return { size: blob.size, length: Math.max(photo.naturalWidth, photo.naturalHeight) };
  });
  expect(info.size).toBeLessThanOrEqual(300 * 1024);
  expect(info.length).toBeLessThanOrEqual(1280);
  await expect(detail.getByRole('button', { name: '待复看', exact: true })).toHaveAttribute('aria-pressed', 'true');
});
