import { expect, test, type Page } from '@playwright/test';

async function newHouse(page: Page, name: string, first = true) {
  await page.getByRole('button', { name: first ? '开始看房' : '新建房屋', exact: true }).click();
  await page.getByLabel('房源简称').fill(name);
  await page.getByRole('button', { name: '建立档案' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function depart(page: Page, decision: string, source?: string) {
  await page.getByRole('button', { name: '结束本次看房' }).click();
  await expect(page.getByRole('heading', { name: '离场回顾', exact: true })).toBeVisible();
  if (source) await page.getByRole('checkbox', { name: new RegExp(source) }).check();
  await page.getByRole('radio', { name: new RegExp(decision) }).check();
  await page.getByRole('button', { name: '保存离场决定' }).click();
}

test('离线离场，保留原承诺和答复，第二次到访可继续追问', async ({ page, context }) => {
  await page.goto('/');
  await newHouse(page, '桂花里 402');
  await page.getByRole('button', { name: '添加检查项' }).click();
  await page.getByLabel('检查项名称').fill('窗锁');
  await page.getByRole('button', { name: '保存检查项' }).click();
  await page.getByRole('button', { name: '添加记录' }).click();
  await page.getByRole('button', { name: '对方承诺' }).click();
  await page.getByLabel('承诺人（选填）').fill('房东');
  await page.getByLabel('记录内容').fill('签约前更换窗锁');
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles('design-systems/jujian/assets/media/flat-original.jpg');
  await expect(page.getByRole('button', { name: '移除照片' })).toBeVisible();
  await page.getByRole('button', { name: '保存记录' }).click();
  await expect(page.locator('.finding-card img')).toBeVisible();

  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await depart(page, '安排复看', '签约前更换窗锁');
  await expect(page.getByRole('heading', { name: '复看待办', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '记录答复', exact: true }).click();
  await page.getByLabel('答复内容').fill('房东已约周五更换');
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (value.replies?.length) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException('模拟空间不足', 'QuotaExceededError');
      }
      return original.call(this, value, ...args);
    };
  });
  await page.getByRole('button', { name: '保存答复' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('答复内容')).toHaveValue('房东已约周五更换');
  await page.getByRole('dialog').getByRole('button', { name: /保存答复|重试/ }).click();
  await expect(page.getByText('房东已约周五更换', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '标记完成' }).click();
  await expect(page.getByRole('region', { name: '已完成', exact: true }).getByRole('button', { name: '重新打开' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '重新打开' }).click();
  await expect(page.getByRole('button', { name: '标记完成' })).toBeVisible();
  await page.getByRole('button', { name: '开始复看' }).click();
  await expect(page.getByText('看房清单 · 第 2 次到访')).toBeVisible();
  const lock = page.locator('.check-row').filter({ hasText: '窗锁' });
  await expect(lock).toContainText('未查');
  await lock.click();
  await expect(page.locator('.finding-card')).toHaveCount(0);
  await page.getByRole('button', { name: '添加记录' }).click();
  await page.getByLabel('记录内容').fill('新窗锁开关正常');
  await page.getByRole('button', { name: '保存记录' }).click();
  await expect(page.locator('.finding-card')).toContainText('新窗锁开关正常');
  await depart(page, '继续谈');
  await expect(page.getByRole('heading', { name: '复看待办', exact: true })).toBeVisible();
  await expect(page.getByText('房东已约周五更换', { exact: true })).toBeVisible();
  const history = page.getByRole('region', { name: '到访记录' });
  await history.locator('summary').filter({ hasText: '首次到访' }).click();
  const promise = history.locator('li.history-source').filter({ hasText: '签约前更换窗锁' });
  await promise.locator('summary').filter({ hasText: '现场照片' }).click();
  await expect(promise.getByRole('img')).toBeVisible();
  await promise.getByRole('button', { name: '已加入 · 查看待办' }).click();
  const pending = page.getByRole('region', { name: '未完成', exact: true });
  await expect(pending.locator('.todo-row')).toHaveCount(1);
  const water = history.locator('li.history-source').filter({ hasText: '用水与渗漏' });
  await water.getByRole('button', { name: '加入待办', exact: true }).click();
  await water.getByRole('button', { name: '已加入 · 查看待办' }).click();
  await expect(pending.locator('.todo-row')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '返回房屋档案' }).click();
  await expect(page.getByRole('region', { name: '谈判签约的房屋' })).toContainText('桂花里 402');
});

test('放弃的房屋可找回，切换另一套房时各自的待办独立', async ({ page }) => {
  await page.setViewportSize({ width: 1240, height: 900 });
  await page.goto('/');
  await newHouse(page, '一号院');
  await depart(page, '放弃此房', '用水与渗漏');
  await expect(page.getByRole('heading', { name: '房屋档案', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /一号院/ })).toBeHidden();
  await newHouse(page, '二号院', false);
  await page.getByRole('button', { name: /复看待办/ }).click();
  await expect(page.getByRole('button', { name: '记录答复' })).toHaveCount(0);
  await page.getByRole('button', { name: '返回房屋档案' }).click();
  await page.locator('summary').filter({ hasText: '已放弃' }).click();
  await page.getByRole('button', { name: /一号院/ }).click();
  await page.getByRole('button', { name: '恢复此房' }).click();
  await expect(page.getByRole('button', { name: '开始复看' })).toBeVisible();
  await expect(page.getByRole('button', { name: '记录答复' })).toHaveCount(1);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '首页', exact: true }).click();
  await page.getByRole('button', { name: '打开复看待办' }).click();
  await expect(page.getByRole('heading', { name: '复看待办', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回房屋档案' }).click();
  await expect(page.getByRole('region', { name: '待复看的房屋' })).toContainText('一号院');
  await expect(page.getByRole('region', { name: '看房中的房屋' })).toContainText('二号院');
});

test('另一标签开始复看时保留答复，同一标签刷新后仍可找回草稿', async ({ page, context }) => {
  await page.goto('/');
  await newHouse(page, '双窗小院');
  await depart(page, '安排复看', '用水与渗漏');
  await page.getByRole('button', { name: '记录答复' }).click();
  await page.getByLabel('答复内容').fill('物业周四来查水压');
  const second = await context.newPage();
  await second.goto('/');
  await second.getByRole('button', { name: '开始复看' }).click();
  await expect(second.getByText('看房清单 · 第 2 次到访')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('双窗小院 · 看房中', { exact: true })).toBeAttached();
  await expect(page.getByLabel('答复内容')).toHaveValue('物业周四来查水压');
  await page.reload();
  if (!await page.getByRole('dialog').count()) await page.getByRole('button', { name: '记录答复' }).click();
  await expect(page.getByLabel('答复内容')).toHaveValue('物业周四来查水压');
  await page.getByRole('button', { name: '保存答复' }).click();
  await expect(page.getByText('物业周四来查水压', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '记录答复' }).click();
  await expect(page.getByLabel('答复内容')).toBeEmpty();
});

test('另一标签修改了承诺，离场前必须重新确认选入待办的原话', async ({ page, context }) => {
  await page.goto('/');
  await newHouse(page, '竹园');
  await page.getByRole('button', { name: '添加记录' }).click();
  await page.getByRole('button', { name: '对方承诺' }).click();
  await page.getByLabel('记录内容').fill('房东负责维修');
  await page.getByRole('button', { name: '保存记录' }).click();
  await expect(page.locator('.finding-card')).toContainText('房东负责维修');
  const second = await context.newPage();
  await second.goto('/');
  await page.getByRole('button', { name: '结束本次看房' }).click();
  await page.getByRole('checkbox', { name: /房东负责维修/ }).check();
  const water = page.getByRole('region', { name: '未查与待复看' }).getByRole('checkbox', { name: /用水与渗漏/ });
  await water.check();
  await page.getByRole('radio', { name: '继续谈' }).check();
  await second.getByRole('button', { name: '编辑记录' }).click();
  await second.getByLabel('记录内容').fill('租客负责维修');
  await second.getByRole('button', { name: '保存记录' }).click();
  await expect(second.locator('.finding-card')).toContainText('租客负责维修');
  await page.getByRole('button', { name: '保存离场决定' }).click();
  const revised = page.getByRole('checkbox', { name: /租客负责维修/ });
  await expect(revised).toBeVisible();
  await expect(revised).not.toBeChecked();
  await expect(water).toBeChecked();
  await revised.check();
  await page.getByRole('button', { name: /保存离场决定|重试/ }).click();
  const pending = page.getByRole('region', { name: '未完成', exact: true });
  await expect(pending.getByRole('heading', { name: '租客负责维修' })).toBeVisible();
  await expect(pending.getByRole('heading', { name: '用水与渗漏' })).toBeVisible();
  await expect(pending.locator('.todo-row')).toHaveCount(2);
});

test('两个标签提交不同离场决定时显示先保存的决定', async ({ page, context }) => {
  await page.goto('/');
  await newHouse(page, '朝南小院');
  const second = await context.newPage();
  await second.goto('/');
  await page.getByRole('button', { name: '结束本次看房' }).click();
  await page.getByRole('radio', { name: '放弃此房' }).check();
  await depart(second, '继续谈');
  await expect(second.getByText('朝南小院 · 谈判签约', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '保存离场决定' }).click();
  await expect(page.getByRole('heading', { name: '复看待办' })).toBeVisible();
  await expect(page.getByText('朝南小院 · 谈判签约', { exact: true })).toBeVisible();
});

test('离场选约定时间，重开首页后能找回复看日期，并可在待办中改期', async ({ page }) => {
  await page.goto('/');
  await newHouse(page, '南园');
  await page.getByRole('button', { name: '结束本次看房' }).click();
  await expect(page.locator('.review-group').first().getByRole('heading')).toContainText('未查与待复看');
  await page.getByRole('radio', { name: '安排复看' }).check();
  await page.getByLabel('复看时间（选填）').fill('2028-02-29T00:05');
  await page.getByRole('button', { name: '保存离场决定' }).click();
  await expect(page.locator('time[datetime="2028-02-29T00:05"]')).toContainText('2028年2月29日 00:05');
  await page.getByRole('button', { name: '居间首页' }).click();
  await page.reload();
  await expect(page.locator('.journey-action')).toContainText('2028年2月29日 00:05');
  await page.getByRole('button', { name: '打开复看待办' }).click();
  await page.getByRole('button', { name: '修改复看时间' }).click();
  await page.getByLabel('复看时间（选填）').fill('2028-03-01T18:30');
  await page.getByRole('button', { name: '保存复看时间' }).click();
  await expect(page.locator('time[datetime="2028-03-01T18:30"]')).toContainText('18:30');
  await page.locator('.history-visit > summary').click();
  await expect(page.locator('.history-content')).toContainText('2028年2月29日 00:05');
});
