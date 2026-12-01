import { expect, test, type Page, type Route } from '@playwright/test';
import type { AnalysisRequest } from '../src/analysis-model';

test.use({ serviceWorkers: 'block' });

const service = {
  available: true, provider: '测试处理方', model: '合成模型', retention: '本用例在浏览器拦截请求并返回虚构候选。',
  policyUrl: 'https://example.com/test-policy', policyVersion: 'fixture-v1',
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog');
const candidates = (page: Page) => page.getByRole('region', { name: '可选自动分析' });

async function openHouse(page: Page, entry = '核对合同') {
  await page.goto('/');
  if (entry === '核对合同') await page.getByText('已经拿到合同？', {exact:true}).click();
  await button(page, entry).click();
  await page.getByLabel('房源简称').fill('岚溪测试房');
  await button(page, '建立档案').click();
}

async function addPromise(page: Page, text: string, speaker: string) {
  await button(page, '添加记录').click();
  await button(page, '对方承诺').click();
  await page.getByLabel('记录内容').fill(text);
  await page.getByLabel('承诺人（选填）').fill(speaker);
  await button(page, '保存记录').click();
  await expect(page.locator('.finding-card').filter({ hasText: text })).toBeVisible();
}

async function importContract(page: Page, text: string) {
  await page.getByRole('textbox', { name: '合同原文', exact: true }).fill(text);
  await page.getByLabel('核对范围').selectOption('full');
  await button(page, '开始手动核对').click();
  await expect(button(page, '准备自动分析')).toBeVisible();
}

async function openPreview(page: Page, start: string) {
  await button(page, start).click();
  await button(page, '生成发送预览').click();
  await expect(dialog(page).getByRole('heading', { name: '本次发送内容' })).toBeVisible();
}

test('拒绝外发和未启用服务均无 POST，仍可保存手动核对项', async ({ page }) => {
  let available = true;
  let posts = 0;
  await page.route('**/api/contract-analysis', async route => {
    if (route.request().method() === 'POST') posts++;
    await route.fulfill({ json: { ...service, available } });
  });
  await openHouse(page);
  await importContract(page, '押金应于交接后三日退还。');
  await openPreview(page, '准备自动分析');
  await expect(button(page, '确认发送分析')).toBeEnabled();
  await button(page, '拒绝发送，仅手动核对').click();
  await expect(page.getByText('已选择手动核对，本次内容未发送。')).toBeVisible();
  available = false;
  await openPreview(page, '准备自动分析');
  await expect(dialog(page).getByText(/当前环境未启用自动分析服务/)).toBeVisible();
  await expect(dialog(page).getByText(service.retention)).toBeVisible();
  await expect(button(page, '确认发送分析')).toBeDisabled();
  await button(page, '拒绝发送，仅手动核对').click();
  await button(page, '新建待问').click();
  await dialog(page).getByLabel('引用原句').fill('交接后三日退还');
  await dialog(page).getByLabel('具体问法').fill('交接日如何确认？');
  await button(page, '保存待问').click();
  await expect(page.getByRole('article', { name: '交接日如何确认？', exact: true })).toBeVisible();
  expect(posts).toBe(0);
});

test('按脱敏预览发出所选片段与承诺，中断重试不改写人工记录', async ({ page }) => {
  const posts: AnalysisRequest[] = [];
  const quote = '交还钥匙后七日内退还押金。';
  const firstQuestion = '押金具体哪天退还？';
  const invalidQuote = '签字后房东无条件免收全部押金。';
  const acceptedQuestion = '请在交接单上写明押金到账日期。';
  await page.route('**/api/contract-analysis', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: service });
    const request: AnalysisRequest = route.request().postDataJSON();
    posts.push(request);
    if (posts.length === 1) return route.fulfill({ status: 504, json: { error: '合成超时' } });
    return route.fulfill({ json: { requestId: request.requestId, candidates: [
      { promiseId: 'p1', comparison: '表述有差异', attention: '需要确认', segmentId: 's1',
        quote, question: firstQuestion, reason: '口头承诺与合同给出的退还时间不同。' },
      { category: '额外费用', attention: '重点关注', segmentId: 's1', quote: invalidQuote,
        question: '针对虚构原句的提问', reason: '这一行应被逐字校验拦截。' },
    ] } });
  });
  await openHouse(page, '开始看房');
  const selected = '顾闻说交接当天退押金，电话 13900001111。';
  const excluded = '书柜留在房内供租客使用。';
  await addPromise(page, selected, '顾闻');
  await addPromise(page, excluded, '中介');
  await button(page, '核对合同').click();
  await importContract(page, '岚溪测试房。' + quote + '备注：木棉记号。\n家具清单另附，与押金无关。');
  await button(page, '准备自动分析').click();
  await expect(dialog(page).getByRole('checkbox', { name: selected })).not.toBeChecked();
  await dialog(page).getByRole('checkbox', { name: selected }).check();
  await dialog(page).getByRole('checkbox', { name: /第 2 段/ }).uncheck();
  await button(page, '生成发送预览').click();
  const material = dialog(page).getByRole('group', { name: '脱敏后的发送内容' });
  await expect(material).toContainText('木棉记号');
  await button(page, '返回调整').click();
  await dialog(page).getByLabel('额外遮盖的文字（每行一项）').fill('木棉记号');
  await button(page, '生成发送预览').click();
  await expect(material).toContainText('[已遮盖]');
  await expect(material).not.toContainText(/木棉记号|岚溪测试房|顾闻|13900001111|家具清单|书柜/);
  await expect(dialog(page).getByText(service.retention)).toBeVisible();
  const previewTexts = await material.locator('p').allTextContents();
  expect(posts).toHaveLength(0);
  await button(page, '确认发送分析').click();
  await expect(candidates(page)).toContainText('分析未完成');
  await expect(button(page, '先手动核对')).toBeVisible();
  await page.reload();
  await openPreview(page, '重新分析');
  await expect(material.locator('p')).toHaveText(previewTexts);
  await button(page, '确认发送分析').click();
  await expect(candidates(page)).toContainText('有 1 项未通过来源或内容校验');
  expect(posts).toHaveLength(2);
  expect(posts[0].requestId).toBeTruthy();
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toEqual({
    requestId: posts[0].requestId, policyVersion: service.policyVersion, confirmed: true, scope: 'excerpt',
    segments: [{ id: 's1', text: previewTexts[0] }], promises: [{ id: 'p1', text: previewTexts[1] }],
  });
  await expect(page.getByText(invalidQuote)).toHaveCount(0);
  await expect(page.getByText('针对虚构原句的提问')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '加入复看清单', exact: true })).toHaveCount(0);
  await button(page, '定位候选原句').click();
  await expect(dialog(page).locator('mark')).toHaveText(quote);
  await button(page, '关闭').click();
  await button(page, '采纳为待处理项').click();
  const current = page.getByRole('article', { name: firstQuestion, exact: true });
  await expect(current.getByText('待处理', { exact: true })).toBeVisible();
  await current.getByRole('button', { name: '修正核对项' }).click();
  await dialog(page).getByLabel('具体问法').fill(acceptedQuestion);
  await button(page, '保存待问').click();
  const manual = page.getByRole('article', { name: acceptedQuestion, exact: true });
  await manual.getByRole('button', { name: '加入复看清单' }).click();
  await manual.getByRole('button', { name: '标记已核实' }).click();
  await dialog(page).getByLabel('核实依据').selectOption({ label: '补充约定' });
  await dialog(page).getByLabel('依据说明').fill('双方在交接单上确认了日期。');
  await button(page, '保存核实').click();
  await openPreview(page, '重新分析');
  await button(page, '确认发送分析').click();
  await expect(button(page, '查看已保存核对项')).toBeVisible();
  await page.reload();
  await expect(manual).toContainText('已核实 · 补充约定');
  await expect(manual.getByRole('button', { name: '已加入 · 查看清单' })).toBeVisible();
  await expect(button(page, '采纳为待处理项')).toHaveCount(0);
  await button(page, '查看已保存核对项').click();
  await expect(manual).toBeFocused();
  await expect(page.locator('.contract-item')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('开始后取消，再次确认才会重发，过期响应不产生候选', async ({ page }) => {
  const requests: AnalysisRequest[] = [];
  let delayed: Route | undefined;
  await page.route('**/api/contract-analysis', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: service });
    const body: AnalysisRequest = route.request().postDataJSON();
    requests.push(body);
    if (requests.length === 1) { delayed = route; return; }
    await route.fulfill({ json: { requestId: body.requestId, candidates: [] } });
  });
  await openHouse(page);
  await importContract(page, '自然损坏的维修费用由双方商议。');
  await openPreview(page, '准备自动分析');
  await button(page, '确认发送分析').click();
  await expect.poll(() => requests.length).toBe(1);
  await button(page, '取消分析').click();
  await expect(candidates(page)).toContainText('已停止等待此次分析');
  await delayed!.fulfill({ json: { requestId: requests[0].requestId, candidates: [{
    category: '维修责任', segmentId: 's1', quote: '维修费用由双方商议',
    question: '过期请求的问题', reason: '过期回复测试。', attention: '需要确认',
  }] } });
  await openPreview(page, '重新分析');
  expect(requests).toHaveLength(1);
  await button(page, '确认发送分析').click();
  await expect(candidates(page)).toContainText('本次没有可供采纳的候选项');
  await expect(page.getByText('过期请求的问题')).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(requests[1].requestId).toBe(requests[0].requestId);
});
