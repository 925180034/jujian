import { expect, test, type Locator, type Page } from '@playwright/test';

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
const archive = (page: Page) => button(page, '房屋档案').click();
const house = (page: Page, name: string) => page.getByRole('group', { name, exact: true });

async function create(page: Page, name: string, first = false) {
  await button(page, first ? '开始看房' : '新建房屋').click();
  await page.getByLabel('房源简称').fill(name);
  await button(page, '建立档案').click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function record(page: Page, body: string, photo = false) {
  await button(page, '添加记录').click();
  await button(page, '对方承诺').click();
  await page.getByLabel('记录内容').fill(body);
  if (photo) {
    await page.getByLabel('选择现场照片').setInputFiles('design-systems/jujian/assets/media/flat-original.jpg');
    await expect(button(page, '移除照片')).toBeVisible();
  }
  await button(page, '保存记录').click();
  await expect(page.getByText(body, { exact: true })).toBeVisible();
}

async function preview(page: Page, name: string) {
  const menu = house(page, name).locator('.archive-more');
  if (await menu.getAttribute('open') === null) await menu.locator('summary').click();
  await button(house(page, name), '删除此房').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toContainText(name);
  await expect(button(dialog, '确认永久删除')).toBeEnabled();
  return dialog;
}

test('确认前列出本房统计，取消保留内容，删除后另一套房的承诺仍可找回', async ({ page, context }) => {
  await page.goto('/');
  await create(page, '合成房 B', true);
  await record(page, 'B 的窗锁会更换');
  const other = await context.newPage();
  await other.goto('/');
  await button(other, '添加记录').click();
  await other.getByLabel('记录内容').fill('B 的新草稿');
  await create(page, '合成房 A');
  await record(page, 'A 的水管会检修', true);
  await button(page, '核对合同').click();
  await page.getByLabel('合同原文', { exact: true }).fill('水管维修由出租方承担。\n押金在三天内退还。');
  await button(page, '开始手动核对').click();
  await button(page, '关联原句').click();
  await page.getByLabel('对照结论').selectOption({ label: '文字相符' });
  await page.getByLabel('引用原句').fill('水管维修由出租方承担');
  await page.getByLabel('具体问法').fill('如何安排维修？');
  await button(page, '保存待问').click();
  await button(page, '加入复看清单').click();
  await expect(button(page, '已加入 · 查看清单')).toBeVisible();
  await archive(page);
  const dialog = await preview(page, '合成房 A');
  for (const [label, value] of Object.entries({
    '到访': '1 次', '检查项': '4 项', '观察与承诺': '1 条', '现场照片': '1 张',
    '合同版本': '1 份', '合同原文': '2 段', '分析记录': '0 条', '合同核对项': '1 项', '复看待办': '1 项',
  })) {
    const row = dialog.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) });
    await expect(row.locator('dd')).toHaveText(value);
  }
  await expect(dialog).toContainText('无法恢复');
  await expect(dialog).toContainText('放弃此房');
  await expect(button(dialog, '取消')).toBeFocused();
  await button(dialog, '取消').click();
  await expect(button(house(page, '合成房 A'), '删除此房')).toBeFocused();
  await button(house(page, '合成房 A'), '核对合同').click();
  await expect(page.getByText('如何安排维修？', { exact: true })).toBeVisible();
  await archive(page);
  await button(await preview(page, '合成房 A'), '确认永久删除').click();
  await expect(house(page, '合成房 A')).toHaveCount(0);
  await expect(other.getByLabel('记录内容')).toHaveValue('B 的新草稿');
  await page.reload();
  await expect(page.getByRole('heading', { name: '房屋档案', exact: true })).toBeVisible();
  await house(page, '合成房 B').getByRole('button', { name: /合成房 B/ }).click();
  await expect(page.getByText('B 的窗锁会更换', { exact: true })).toBeVisible();
});

test('范围变化要求重新确认，事务失败可重试，删除最后一套房后重开档案空态', async ({ page, context }) => {
  await page.goto('/');
  await create(page, '合成末套', true);
  const other = await context.newPage();
  await other.goto('/');
  await archive(page);
  const dialog = await preview(page, '合成末套');
  await button(other, '添加检查项').click();
  await other.getByLabel('检查项名称').fill('防盗窗');
  await button(other, '保存检查项').click();
  await expect(other.getByRole('heading', { name: '防盗窗', exact: true })).toBeVisible();
  await button(dialog, '确认永久删除').click();
  await expect(dialog.getByRole('alert')).toContainText('重新确认');
  await expect(dialog.getByText('5 项', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const run = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = run.apply(this, args);
      if (tx.mode === 'readwrite') {
        IDBDatabase.prototype.transaction = run;
        queueMicrotask(() => tx.abort());
      }
      return tx;
    };
  });
  await button(dialog, '确认永久删除').click();
  await expect(dialog.getByRole('alert')).toContainText('失败');
  await expect(other.getByRole('heading', { name: '合成末套', exact: true })).toBeVisible();
  await button(dialog, '重试删除').click();
  for (const tab of [page, other]) {
    await expect(tab.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
    await tab.reload();
    await expect(tab.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
  }
});

test('删除后其他标签的合同原文和未保存记录关闭，恢复标签页仍回到档案', async ({ page, context }) => {
  const name = '合成多标签房';
  const draft = '待删除的合成草稿';
  const original = '待删除的合成合同原句。';
  await page.goto('/');
  await create(page, name, true);
  const editor = await context.newPage();
  await editor.goto('/');
  await button(editor, '添加记录').click();
  await editor.getByLabel('记录内容').fill(draft);
  await editor.getByLabel('记录内容').blur();
  const storedDraft = () => editor.evaluate(text => Object.values(localStorage).some(value => value.includes(text)), draft);
  await expect.poll(storedDraft).toBe(true);
  await button(page, '核对合同').click();
  await page.getByLabel('合同原文', { exact: true }).fill(original);
  await button(page, '开始手动核对').click();
  await button(page, '查看可读原文').click();
  await expect(page.getByRole('dialog')).toContainText(original);
  const suspended = await context.newPage();
  await suspended.goto('/');
  await button(suspended, '核对合同').click();
  await expect(suspended.getByRole('heading', { name: '合同核对' })).toBeVisible();
  await suspended.goto('about:blank');
  const deleter = await context.newPage();
  await deleter.goto('/');
  await archive(deleter);
  await button(await preview(deleter, name), '确认永久删除').click();
  await expect(deleter.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
  await suspended.goto('/');
  for (const tab of [page, editor, suspended]) {
    await expect(tab.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
    await expect(tab.getByRole('dialog')).toHaveCount(0);
    await tab.reload();
    await expect(tab.getByRole('heading', { name: '房屋档案', exact: true })).toBeVisible();
    await expect(tab.getByText(original, { exact: true })).toHaveCount(0);
    expect(await tab.evaluate(text => Object.values(sessionStorage).some(value => value.includes(text)), draft)).toBe(false);
  }
  await expect.poll(storedDraft).toBe(false);
});

test('已删除档案的草稿清理失败，重试只清理残留草稿', async ({ page }) => {
  const draft = '测试待清理的草稿';
  await page.goto('/');
  await create(page, '合成清理房', true);
  await button(page, '添加记录').click();
  await page.getByLabel('记录内容').fill(draft);
  await page.getByLabel('记录内容').blur();
  const hasDraft = () => page.evaluate(text => Object.values(localStorage).some(value => value.includes(text)), draft);
  await expect.poll(hasDraft).toBe(true);
  await button(page.getByRole('dialog'), '关闭').click();
  await archive(page);
  const dialog = await preview(page, '合成清理房');
  await page.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (this === localStorage && key.startsWith('jujian.draft.v1/')) throw new DOMException('模拟草稿清理失败');
      return remove.call(this, key);
    };
    window.addEventListener('test-restore-storage', () => { Storage.prototype.removeItem = remove; }, { once: true });
  });
  await button(dialog, '确认永久删除').click();
  await expect(page.getByRole('heading', { name: '还没有房屋档案' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('档案已删除');
  expect(await hasDraft()).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('test-restore-storage')));
  await button(page, '重试清理').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(hasDraft).toBe(false);
});
