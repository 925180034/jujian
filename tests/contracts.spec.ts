import { prepareOffline } from './prepare-offline';
import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const details = (page: Page) => page.getByRole('dialog');
const files = 'tests/fixtures/contracts/';

async function enterHouse(page: Page, entry: string, name: string) {
  if (entry === '核对合同') await page.getByText('已经拿到合同？', {exact:true}).click();
  await button(page, entry).click();
  await page.getByLabel('房源简称').fill(name);
  await button(page, '建立档案').click();
  await expect(details(page)).toHaveCount(0);
}

async function importPaste(page: Page, text: string) {
  await page.getByRole('textbox', { name: '合同原文', exact: true }).fill(text);
  await button(page, '开始手动核对').click();
  await expect(page.getByRole('combobox', { name: '合同版本', exact: true })).toBeVisible();
}

test('无看房记录也可离线核对节选，待办能回到原句并留下口头核实历史', async ({ page, context }) => {
  await page.goto('/');
  await enterHouse(page, '核对合同', '福安里');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  const text = '押一付三。押金退还。钥匙交接后，押金退还。';
  await importPaste(page, text);
  await expect(page.getByText(/仅核对本次节选/).first()).toBeVisible();
  await button(page, '新建待问').click();
  const dialog = details(page);
  await dialog.getByLabel('事项类别').selectOption({ label: '租金押金' });
  await dialog.getByLabel('具体问法').fill('交接后几天退押金？');
  await dialog.getByLabel('引用原句').fill('押金退还');
  await dialog.getByLabel('出现位置').selectOption({ index: 2 });
  await dialog.getByRole('button', { name: '保存待问' }).click();
  await button(page, '定位原句').click();
  await expect(dialog.locator('mark')).toHaveText('押金退还');
  const before = await dialog.locator('mark').evaluate(mark => mark.previousSibling?.textContent);
  expect(before).toContain('钥匙交接后，');
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await button(page, '记录沟通答复').click();
  await dialog.getByRole('textbox', { name: '答复内容' }).fill('中介说需要房东确认');
  await dialog.getByRole('button', { name: '保存答复' }).click();
  await expect(page.getByText('已询问', { exact: true })).toBeVisible();
  await expect(page.getByText('已加入清单', { exact: true })).toHaveCount(0);
  await expect(page.getByText('待处理', { exact: true })).toBeVisible();
  await button(page, '加入复看清单').click();
  await button(page, '已加入 · 查看清单').click();
  await expect(page.locator('.todo-row')).toHaveCount(1);
  await expect(page.locator('.todo-row')).toContainText('中介说需要房东确认');
  await expect(page.locator('.todo-row')).toBeFocused();
  await button(page, '记录答复').click();
  await page.getByLabel('答复内容').fill('房东说交接后三天');
  await button(page, '保存答复').click();
  await expect(page.locator('.todo-row')).toContainText('房东说交接后三天');
  await button(page, '查看合同出处').click();
  await button(page, '标记已核实').click();
  await dialog.getByLabel('核实依据').selectOption({ label: '口头答复' });
  await dialog.getByLabel('依据说明').fill('房东当面答复交接后三天退');
  await dialog.getByRole('button', { name: '保存核实' }).click();
  await expect(button(page, '重新打开')).toBeVisible();
  await page.reload();
  await button(page, '重新打开').click();
  await dialog.getByRole('button', { name: '确认重新打开' }).click();
  await expect(button(page, '标记已核实')).toBeVisible();
  await page.getByText('核实历史（2）', { exact: true }).click();
  await expect(page.getByText('房东当面答复交接后三天退', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('现场承诺可与合同原句对照，新版独立核实、旧版只读且不串房', async ({ page }) => {
  await page.setViewportSize({ width: 1240, height: 900 });
  await page.goto('/');
  await enterHouse(page, '开始看房', '榕树巷');
  await button(page, '添加记录').click();
  await button(page, '对方承诺').click();
  await page.getByLabel('记录内容').fill('房东说空调自然损坏他来修');
  await page.getByLabel('承诺人（选填）').fill('周女士');
  await button(page, '保存记录').click();
  await expect(page.locator('.finding-card')).toContainText('周女士');
  await button(page, '核对合同').click();
  await importPaste(page, '设备损坏时，双方协商处理。');
  await button(page, '关联原句').click();
  const dialog = details(page);
  await dialog.getByLabel('对照结论').selectOption({ label: '表述有差异' });
  await dialog.getByLabel('引用原句').fill('双方协商处理');
  await dialog.getByLabel('具体问法').fill('谁付空调维修费？');
  await dialog.getByRole('button', { name: '保存待问' }).click();
  await button(page, '标记已核实').click();
  await dialog.getByLabel('核实依据').selectOption({ label: '补充约定' });
  await dialog.getByLabel('依据说明').fill('已签字的补充约定第 2 条，房东承担维修费');
  await dialog.getByRole('button', { name: '保存核实' }).click();
  await expect(button(page, '重新打开')).toBeVisible();
  await button(page, '加入复看清单').click();
  await expect(button(page, '已加入 · 查看清单')).toBeVisible();
  await button(page, '导入新版本').click();
  await importPaste(page, '空调自然损坏的维修费用由出租人承担。');
  await expect(button(page, '关联原句')).toBeVisible();
  await expect(button(page, '重新打开')).toHaveCount(0);
  const version = page.getByRole('combobox', { name: '合同版本', exact: true });
  const older = await version.getByRole('option', { name: /V1/ }).getAttribute('value');
  await version.selectOption(older!);
  await expect(page.getByText(/只读/).first()).toBeVisible();
  await expect(button(page, '重新打开')).toHaveCount(0);
  await expect(button(page, '定位原句')).toBeVisible();
  await page.reload();
  await expect(version).toHaveValue(older!);
  await button(page, '已加入 · 查看清单').click();
  const history = page.getByRole('region', { name: '历史合同待办', exact: true });
  await expect(history).toContainText('谁付空调维修费？');
  await expect(history.getByRole('button', { name: '记录答复' })).toHaveCount(0);
  await history.getByRole('button', { name: '查看合同出处' }).click();
  await expect(version).toHaveValue(older!);
  await expect(page.getByRole('article', { name: '谁付空调维修费？' })).toBeFocused();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '房屋档案' }).click();
  await enterHouse(page, '新建房屋', '青松里');
  await button(page, '核对合同').click();
  await expect(page.getByRole('textbox', { name: '合同原文', exact: true })).toBeVisible();
  await expect(page.getByText('房东说空调自然损坏他来修')).toHaveCount(0);
  await expect(version).toHaveCount(0);
});

test('离线逐页读取混合 PDF，显示失败页并能定位第 3 页', async ({ page, context }) => {
  await page.goto('/');
  await enterHouse(page, '核对合同', '桂园');
  await prepareOffline(page, 'PDF');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await button(page, '选择 PDF').click();
  await page.getByLabel('选择 PDF 文件').setInputFiles(files + 'partial.pdf');
  const ack = page.getByRole('checkbox', { name: /仅核对已读取的页面/ });
  await expect(ack).toBeVisible();
  await expect(button(page, '开始手动核对')).toBeDisabled();
  await ack.check();
  await button(page, '开始手动核对').click();
  await expect(page.getByText(/仅核对已读部分/).first()).toBeVisible();
  await button(page, '新建待问').click();
  const dialog = details(page);
  await dialog.getByLabel('原文位置').selectOption({ index: 1 });
  await expect(dialog.getByLabel('可选择的合同原文')).toHaveValue(/出租人维修/);
  await dialog.getByLabel('引用原句').fill('空调自然损坏由出租人维修');
  await dialog.getByLabel('具体问法').fill('报修找谁？');
  await dialog.getByRole('button', { name: '保存待问' }).click();
  await button(page, '定位原句').click();
  await expect(dialog.getByText(/第 3 页/).first()).toBeVisible();
  await expect(dialog.locator('mark')).toHaveText('空调自然损坏由出租人维修');
});

test('扫描或加密 PDF 可改为粘贴；写入失败保留原文，重试只有一版', async ({ page }) => {
  await page.goto('/');
  await enterHouse(page, '核对合同', '柳堤');
  await button(page, '选择 PDF').click();
  const file = page.getByLabel('选择 PDF 文件');
  await file.setInputFiles(files + 'scan.pdf');
  await expect(page.getByText(/扫描|无可提取文字/).first()).toBeVisible();
  await expect(button(page, '开始手动核对')).toBeDisabled();
  await file.setInputFiles(files + 'encrypted.pdf');
  await expect(page.getByText(/加密|密码/).first()).toBeVisible();
  await button(page, '粘贴条款').click();
  const input = page.getByRole('textbox', { name: '合同原文', exact: true });
  await input.fill('物业费由出租人支付。');
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(value, ...args) {
      if (value.source === 'paste' && value.segments) {
        IDBObjectStore.prototype.add = add;
        throw new DOMException('模拟空间不足', 'QuotaExceededError');
      }
      return add.call(this, value, ...args);
    };
  });
  await button(page, '开始手动核对').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(input).toHaveValue('物业费由出租人支付。');
  await page.getByRole('button', { name: /重试|开始手动核对/ }).click();
  await expect(page.getByRole('combobox', { name: '合同版本', exact: true }).getByRole('option')).toHaveCount(1);
});

test('跨标签修正问题后保留旧答复的出处，正在编辑的回答须重新确认', async ({ page, context }) => {
  await page.goto('/');
  await enterHouse(page, '核对合同', '白石里');
  await importPaste(page, '物业费另行收取。');
  await button(page, '新建待问').click();
  const dialog = details(page);
  await dialog.getByLabel('引用原句').fill('物业费另行收取');
  await dialog.getByLabel('具体问法').fill('物业费谁付？');
  await button(page, '保存待问').click();
  await button(page, '记录沟通答复').click();
  await dialog.getByRole('textbox', { name: '答复内容' }).fill('由房东付');
  await button(page, '保存答复').click();
  await button(page, '加入复看清单').click();
  await button(page, '已加入 · 查看清单').click();
  await button(page, '记录答复').click();
  await dialog.getByLabel('答复内容').fill('业主支付');

  const other = await context.newPage();
  await other.goto('/');
  await button(other, '核对合同').click();
  await button(other, '修正核对项').click();
  await details(other).getByLabel('具体问法').fill('物业费每月几号收？');
  await button(other, '保存待问').click();
  await expect(other.getByRole('heading', { name: '物业费每月几号收？' })).toBeVisible();
  await expect(other.getByText('已询问', { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(button(page, '按当前问题记录答复')).toBeVisible();
  await expect(dialog.getByLabel('答复内容')).toHaveValue('业主支付');
  await expect(button(page, '保存答复')).toBeDisabled();
  await button(page, '关闭').click();
  await expect(page.locator('.todo-row')).toContainText('物业费每月几号收？');
  await expect(page.locator('.reply-history')).toContainText('物业费谁付？');
  await expect(page.locator('.reply-history')).toContainText('由房东付');
  await expect(page.locator('.reply-history')).not.toContainText('业主支付');
});
