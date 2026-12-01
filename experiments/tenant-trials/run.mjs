import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, devices, expect } from '@playwright/test';
import { scenarios } from './scenarios.mjs';

const baseURL = process.env.TRIAL_BASE_URL || 'http://127.0.0.1:4175';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname)) {
  throw new Error('试用仅访问本机生产预览。');
}
const out = path.resolve('test-results/tenant-trials');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const topicRow = (page, topic) => page.getByRole('region', { name: '检查项目' }).getByRole('button', { name: new RegExp(topic) });
const archive = (page) => button(page.getByRole('navigation', { name: '移动端导航' }), '房屋档案').click();
const capture = (page, name) => page.screenshot({ path: path.join(out, name + '.png'), scale: 'css', animations: 'disabled' });

async function record(page, { entry, name, topic, body, observation = false }, measure) {
  const actions = [];
  async function act(label, operation) {
    await operation;
    actions.push(label);
  }
  await act(entry, page.getByRole('button', { name: new RegExp('^' + entry) }).click());
  await act('输入房源简称', page.getByLabel('房源简称').fill(name));
  await act('建立档案', button(page, '建立档案').click());
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  if (measure) await measure();
  if ((await topicRow(page, topic).getAttribute('aria-current')) !== 'true') {
    await act('选择' + topic, topicRow(page, topic).click());
  }
  await act('记一条', button(page, '记一条').click());
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(name + ' · ' + topic);
  await expect(dialog.getByLabel('记录内容')).toBeFocused();
  await expect(button(dialog, '现场观察')).toHaveAttribute('aria-pressed', 'true');
  if (!observation) await act('对方承诺', button(dialog, '对方承诺').click());
  await act('输入记录内容', dialog.getByLabel('记录内容').fill(body));
  await act('保存记录', button(dialog, '保存记录').click());
  const saved = page.locator('.finding-card').filter({ hasText: body });
  await expect(saved).toContainText(observation ? '现场观察' : '对方承诺');
  return actions;
}

async function trial(browser, s) {
  const context = await browser.newContext({
    ...devices['Pixel 7'], baseURL, locale: 'zh-CN', timezoneId: 'Asia/Shanghai',
  });
  context.setDefaultTimeout(5500);
  try {
    let page = await context.newPage();
    await page.clock.setFixedTime(new Date('2026-11-30T14:00:00+08:00'));
    await page.goto('/');
    await expect(button(page, '开始看房')).toBeVisible();
    if (s.id === 'repair') await capture(page, '01-home');
    let addVisible;
    const first = await record(page, {
      entry: s.shortcut ? s.topic : '开始看房', name: s.house, topic: s.topic, body: s.note, observation: s.observation,
    }, async () => {
      const add = await button(page, '记一条').boundingBox({ timeout: 3500 });
      const bottom = await page.getByRole('navigation', { name: '移动端导航' }).boundingBox();
      addVisible = add.y >= 0 && add.y + add.height <= bottom.y;
      expect(addVisible).toBe(true);
      if (s.id === 'repair') await capture(page, '02-first-visit');
    });
    if (s.decision) {
      await button(page, '结束本次看房').click();
      await page.getByRole('radio', { name: new RegExp(s.decision) }).check();
      await button(page, '保存离场决定').click();
      const destination = s.decision === '放弃此房' ? '房屋档案' : '复看待办';
      await expect(page.getByRole('heading', { name: destination, exact: true })).toBeVisible();
    }
    await archive(page);
    await record(page, { entry: '新建房屋', name: s.other, topic: s.topic, body: s.otherNote });
    if (s.offline) {
      await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      await context.setOffline(true);
    }
    await page.close();
    page = await context.newPage();
    await page.clock.setFixedTime(new Date('2026-12-01T14:00:00+08:00'));
    await page.goto('/');
    await expect(page.getByRole('main')).toContainText(s.other);
    if (s.offline) expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await archive(page);
    const target = page.getByRole('group', { name: s.house, exact: true });
    await expect(page.getByRole('group', { name: s.other, exact: true })).toBeVisible();
    if (s.decision === '放弃此房') {
      await expect(target).toHaveCount(0);
      await page.getByText('已放弃（1）', { exact: true }).click();
    }
    if (s.id === 'deposit') await capture(page, '03-similar-rooms');
    await target.getByRole('button', { name: new RegExp(s.house) }).click();
    if (s.decision) {
      if (s.decision === '放弃此房') {
        await button(page, '恢复此房').click();
        await expect(button(page, '开始复看')).toBeVisible();
      }
      const history = page.getByRole('region', { name: '到访记录' });
      const note = history.getByText(s.note, { exact: true });
      if (!await note.isVisible()) await history.locator('summary').filter({ hasText: '首次到访' }).click();
      await expect(note).toBeVisible();
      await expect(history.getByText(s.otherNote, { exact: true })).toHaveCount(0);
      if (s.observation) {
        await expect(button(history, '编辑记录')).toHaveCount(0);
        await note.scrollIntoViewIfNeeded();
        await capture(page, '04-observation-history');
      }
    } else {
      await topicRow(page, s.topic).click();
      await expect(page.getByText(s.note, { exact: true })).toBeVisible();
      await expect(page.getByText(s.otherNote, { exact: true })).toHaveCount(0);
    }
    await button(page, '核对合同').click();
    await page.getByRole('textbox', { name: '合同原文', exact: true }).fill(s.excerpt);
    await button(page, '开始手动核对').click();
    const promises = page.getByRole('region', { name: '现场承诺对照' });
    await expect(promises).toBeVisible();
    await expect(promises).not.toContainText(s.otherNote);
    if (s.observation) {
      await promises.getByText('从本房到访记录选取', { exact: true }).click();
      await expect(promises).not.toContainText(s.otherNote);
      await promises.getByRole('button', { name: new RegExp(s.note) }).click();
    } else {
      await expect(promises).toContainText(s.note);
      await button(promises, '关联原句').click();
    }
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('对照结论').selectOption({ label: s.comparison });
    if (!s.offline) await dialog.getByLabel('引用原句').fill(s.excerpt);
    await dialog.getByLabel('具体问法').fill(s.question);
    await button(dialog, '保存待问').click();
    const item = page.getByRole('article', { name: s.question, exact: true });
    await expect(item).toContainText('待处理');
    await expect(item).toContainText(s.note);
    if (s.offline) {
      await expect(item).toContainText('在此范围内未找到对应原句');
      await expect(button(item, '定位原句')).toHaveCount(0);
      await item.scrollIntoViewIfNeeded();
      await capture(page, '05-excerpt-scope');
    } else {
      await button(item, '定位原句').click();
      await expect(dialog.locator('mark')).toHaveText(s.excerpt);
      await button(dialog, '关闭').click();
    }
    await button(item, '加入复看清单').click();
    await button(item, '已加入 · 查看清单').click();
    const todo = page.locator('.todo-row').filter({ hasText: s.question });
    await expect(todo).toHaveCount(1);
    await button(todo, '查看合同出处').click();
    await expect(item).toBeFocused();
    if (s.observation) {
      await page.reload();
      await item.getByText('查看到访出处', { exact: true }).click();
      const origin = item.locator('details').filter({ hasText: '查看到访出处' });
      await expect(origin).toContainText('首次到访');
      await expect(origin).toContainText(s.topic);
      await expect(origin).toContainText('现场观察');
      await expect(origin.locator('time')).toHaveAttribute('datetime', '2026-11-30T06:00:00.000Z');
      await origin.scrollIntoViewIfNeeded();
      await capture(page, '04-observation-linked');
    }
    return { id: s.id, firstActions: first, addFullyVisibleAfterCreate: addVisible, foundOwnNote: true,
      linkedToFinding: true, quoteLocated: !s.offline, todoReturnedToSource: true };
  } finally {
    await context.close();
  }
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
try {
  const results = [];
  for (const scenario of scenarios) {
    const result = await trial(browser, scenario);
    results.push(result);
    console.log(JSON.stringify(result));
  }
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ chrome: browser.version(), results }, null, 2) + '\n');
} finally {
  await browser.close();
}
