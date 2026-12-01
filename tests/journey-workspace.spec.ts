import { prepareOffline } from './prepare-offline';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';

const button = (scope: Page | FrameLocator, name: string) => scope.getByRole('button', { name, exact: true });
const houseA = '河岸 301';
const houseB = '枣园 502';
const oldNote = '窗台背面有一道旧水印';

async function createHouse(page: Page, name: string, startButton: string) {
  await button(page, startButton).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('房源简称').fill(name);
  await form.getByRole('button', { name: '建立档案', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function openFromArchive(page: Page, name: string, tool: string) {
  await page.getByRole('group', { name, exact: true }).getByRole('button', { name: tool, exact: true }).click();
}

async function goOffline(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.context().setOffline(true);
}

async function choosePhase(page: Page, name: string) {
  await page.getByRole('button', { name: /^切换租房阶段/ }).click();
  await page.getByRole('dialog', { name: '当前租房阶段' }).getByRole('button', { name, exact: true }).click();
}

async function seedOriginalHouse(page: Page) {
  // Open the original schema on the same origin before the application has a chance to upgrade it.
  await page.route('**/seed-old-house', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/seed-old-house');
  await page.evaluate(({ name, note }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('jujian-viewing', 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      const ref = { houseId: 'old-house', visitId: 'old-visit', checkId: 'old-check' };
      const createdAt = 100;
      db.createObjectStore('houses', { keyPath: 'id' }).add({ id: ref.houseId, visitId: ref.visitId, name, createdAt });
      db.createObjectStore('visits', { keyPath: 'id' }).add({ id: ref.visitId, houseId: ref.houseId, createdAt });
      const checks = db.createObjectStore('checks', { keyPath: 'id' });
      checks.createIndex('byVisit', ['houseId', 'visitId']);
      checks.add({ id: ref.checkId, houseId: ref.houseId, visitId: ref.visitId, title: '窗台', hint: '', order: 0, status: '已检查', revision: 2 });
      const findings = db.createObjectStore('findings', { keyPath: 'id' });
      findings.createIndex('byVisit', ['houseId', 'visitId']);
      findings.add({ ...ref, id: 'old-finding', kind: '现场观察', body: note, speaker: '', revision: 1, createdAt, updatedAt: createdAt });
      const locations = db.createObjectStore('locations');
      locations.put(ref, 'last');
      locations.put(ref, 'house/' + ref.houseId);
    };
    request.onsuccess = () => { request.result.close(); resolve(); };
  }), { name: houseA, note: oldNote });
}

test('旧房首次使用六步流程，离线保存的交接清单与另一套房独立', async ({ page }) => {
  await seedOriginalHouse(page);
  await page.goto('/');
  await expect(page.locator('.finding-card')).toContainText(oldNote);
  await createHouse(page, houseB, '新建房屋');
  await button(page, '切换房屋').click();
  await openFromArchive(page, houseA, '租房步骤');
  const viewing = button(page, '切换租房阶段，当前正在看房');
  const moveIn = button(page, '切换租房阶段，当前刚刚入住');
  await viewing.click();
  const phases = page.getByRole('dialog', { name: '当前租房阶段' });
  for (const name of ['租房准备', '正在看房', '即将签约', '刚刚入住', '正在居住', '即将退租']) {
    await expect(phases.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await goOffline(page);
  await phases.getByRole('button', { name: '刚刚入住', exact: true }).click();
  await button(page, '打开交接清单').click();
  const inspected = page.getByRole('checkbox', { name: '拍照记录房间现状' });
  await inspected.click();
  await expect(inspected).toBeChecked();
  await button(page, '关闭').click();
  await page.reload();
  await expect(moveIn).toBeVisible();
  await button(page, '打开交接清单').click();
  await expect(inspected).toBeChecked();
  await button(page, '关闭').click();

  await button(page, '返回房屋档案').click();
  await openFromArchive(page, houseB, '租房步骤');
  await viewing.click();
  await phases.getByRole('button', { name: '刚刚入住', exact: true }).click();
  await button(page, '打开交接清单').click();
  await expect(inspected).not.toBeChecked();
  await button(page, '关闭').click();
  await button(page, '返回房屋档案').click();
  const oldHouse = page.getByRole('group', { name: houseA, exact: true });
  await oldHouse.getByRole('button', { name: new RegExp(houseA) }).click();
  await expect(page.locator('.finding-card')).toContainText(oldNote);
});

test('各阶段的主操作可以保存预算、继续看房、导入合同、打开布置和核对退租清单', async ({ page }) => {
  await page.goto('/');
  await createHouse(page, houseA, '开始看房');
  await button(page, '居间首页').click();
  await button(page, '继续看房').click();
  await expect(page.getByRole('heading', { name: houseA, level: 1, exact: true })).toBeVisible();
  await button(page, '切换房屋').click();
  await openFromArchive(page, houseA, '租房步骤');

  await choosePhase(page, '租房准备');
  await button(page, '制定租房预算').click();
  const budget = page.getByRole('dialog');
  await budget.getByLabel('首月租金（元）').fill('1500');
  await budget.getByLabel('押金（元）').fill('1500');
  await budget.getByLabel('搬家及杂费（元）').fill('100');
  await button(page, '保存预算').click();
  await expect(budget).toContainText('¥3,100');
  await button(page, '关闭').click();
  await page.reload();
  await button(page, '制定租房预算').click();
  await expect(budget.getByLabel('首月租金（元）')).toHaveValue('1500');
  await expect(budget).toContainText('¥3,100');
  await button(page, '关闭').click();

  await choosePhase(page, '即将签约');
  await button(page, '核对合同条款').click();
  await expect(page.getByRole('heading', { name: '合同导入' })).toBeVisible();
  await expect(page.getByLabel('合同原文', { exact: true })).toBeVisible();
  await button(page, '返回房屋档案').click();
  await openFromArchive(page, houseA, '租房步骤');
  await choosePhase(page, '正在居住');
  await button(page, '继续空间布置').click();
  await expect(page.frameLocator('iframe[title="空间布置工作台"]').getByRole('button', { name: '3D 视图' })).toBeVisible();
  await button(page, '返回房屋档案').click();
  await openFromArchive(page, houseA, '租房步骤');
  await choosePhase(page, '即将退租');
  await button(page, '打开退租清单').click();
  const check = page.getByRole('checkbox', { name: '对照入住照片核对房屋现状' });
  await check.click();
  await expect(check).toBeChecked();
});

test('离线打开空间工作台，在平面移动家具，三维与存档按房屋恢复', async ({ page }) => {
  await page.goto('/');
  await createHouse(page, houseA, '开始看房');
  await createHouse(page, houseB, '新建房屋');
  await button(page, '切换房屋').click();
  await prepareOffline(page, '空间布置');
  await goOffline(page);
  await openFromArchive(page, houseA, '空间布置');
  const workspace = page.frameLocator('iframe[title="空间布置工作台"]');
  const desk = workspace.locator('#pieces [data-object="desk"]');
  const deskPosition = () => desk.evaluate(element => {
    const matrix = (element as SVGGraphicsElement).transform.baseVal.getItem(0).matrix;
    return { x: matrix.e, y: matrix.f };
  });
  const deskFace = workspace.locator('#model-faces polygon[data-pick3="desk"]').first();
  const saveState = workspace.locator('#save-state');
  const initial = await deskPosition();
  await button(workspace, '3D 视图').click();
  await expect(deskFace).toBeVisible();
  const initialFace = await deskFace.getAttribute('points');
  expect(initialFace).toBeTruthy();
  await button(workspace, '2D 平面').click();
  await button(workspace, '向右移动 10 厘米').click();
  const moved = { x: initial.x + 10, y: initial.y };
  await expect.poll(deskPosition).toEqual(moved);
  await button(workspace, '3D 视图').click();
  await expect(deskFace).toBeVisible();
  await expect(deskFace).not.toHaveAttribute('points', initialFace!);
  await button(workspace, '保存方案').click();
  await expect(saveState).toContainText('已存至本机');
  await page.reload();
  await button(workspace, '2D 平面').click();
  await expect.poll(deskPosition).toEqual(moved);
  await expect(saveState).toContainText('已存至本机');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await workspace.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(workspace, '向右移动 10 厘米').click();
  await expect.poll(deskPosition).toEqual({ x: moved.x + 10, y: moved.y });
  await button(workspace, '恢复存档').click();
  const restore = page.getByRole('dialog', { name: '恢复本机存档？' });
  await restore.getByRole('button', { name: '恢复此方案', exact: true }).click();
  await expect.poll(deskPosition).toEqual(moved);

  await button(page, '返回房屋档案').click();
  await openFromArchive(page, houseB, '空间布置');
  await expect.poll(deskPosition).toEqual(initial);
  await expect(saveState).toContainText('尚未存档');
  await button(page, '返回房屋档案').click();
  await openFromArchive(page, houseA, '空间布置');
  await expect.poll(deskPosition).toEqual(moved);
});

test('最新合同有待问时先核对，主动核实后可去入住交接验收现场承诺', async ({ page }) => {
  await page.goto('/');
  await createHouse(page, '东门小院', '开始看房');
  await button(page, '添加记录').click();
  await button(page, '对方承诺').click();
  const promise = '房东说入住前会修好卧室空调。';
  await page.getByLabel('记录内容').fill(promise);
  await page.getByLabel('承诺人（选填）').fill('王女士');
  await button(page, '保存记录').click();
  await expect(page.locator('.finding-card')).toContainText(promise);
  await button(page, '核对合同').click();
  await page.getByLabel('合同原文', { exact: true }).fill('房屋按双方约定交付。');
  await button(page, '开始手动核对').click();
  await button(page, '新建待问').click();
  await page.getByLabel('事项类别').selectOption({ label: '维修责任' });
  await page.getByRole('checkbox', { name: '当前范围中未找到对应原句' }).check();
  await page.getByLabel('具体问法').fill('入住前能修好吗？');
  await button(page, '保存待问').click();
  await expect(button(page, '标记已核实')).toBeVisible();
  await button(page, '居间首页').click();
  await page.getByRole('button', { name: /^切换租房阶段/ }).click();
  for (const label of ['刚刚入住', '正在居住', '即将退租']) await expect(button(page, label)).toBeDisabled();
  await button(page, '去核对合同').click();
  await button(page, '标记已核实').click();
  await page.getByLabel('核实依据').selectOption({ label: '补充约定' });
  await page.getByLabel('依据说明').fill('已与房东签署维修约定');
  await button(page, '保存核实').click();
  await expect(button(page, '重新打开')).toBeVisible();
  await button(page, '居间首页').click();
  await choosePhase(page, '刚刚入住');
  await button(page, '打开交接清单').click();
  const receipt = page.getByRole('checkbox', { name: new RegExp(promise) });
  await expect(receipt).not.toBeChecked();
  await receipt.click();
  await expect(receipt).toBeChecked();
  await button(page, '关闭').click();
  await page.reload();
  await button(page, '打开交接清单').click();
  await expect(receipt).toBeChecked();
  await expect(page.getByRole('region', { name: '现场承诺验收' })).toContainText('王女士');
});
