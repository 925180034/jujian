import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function enterHouse(page: Page, entry: string) {
  await page.goto('/');
  if (entry === '核对合同') await page.getByText('已经拿到合同？',{exact:true}).click();
  await button(page, entry).click();
  await page.getByLabel('房源简称').fill('明月里');
  await button(page,'建立档案').click();
}
async function saveText(page: Page, text: string) {
  await page.getByLabel('合同原文',{exact:true}).fill(text);
  await button(page,'开始手动核对').click();
  await expect(page.getByRole('combobox',{name:'合同版本',exact:true})).toBeVisible();
}

test('可在离线环境对比两版条款，分别定位旧文与新文，保留当前版本', async ({page, context}) => {
  await enterHouse(page, '核对合同');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await saveText(page, '租期一年。\n押金七日退。\n双方签字。');
  await button(page,'导入新版本').click();
  await saveText(page, '租期一年。\n押金三日退。\n双方签字。\n附交接清单。');
  await page.getByRole('button',{name:/对比合同版本/}).click();
  const diff=page.getByRole('region',{name:'合同版本对比'});
  await expect(diff.locator('del')).toHaveText('七');
  await expect(diff.locator('ins')).toHaveText(['三','附交接清单。']);
  for (const [v,quote] of [[1,'押金七日退。'],[2,'押金三日退。']] as const) {
    await button(page,`查看 V${v} 第 2 段原文`).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.locator('mark')).toHaveText(quote);
    await expect(dialog).toContainText(`V${v}`);
    await button(page,'关闭').click();
  }
  await expect(page.getByRole('combobox',{name:'合同版本',exact:true}).locator('option:checked')).toHaveText(/V2/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('从看房承诺生成微信沟通文字，手动复制回退可用，手册问法由租客确认保存', async ({page}) => {
  await enterHouse(page,'开始看房');
  await button(page,'添加记录').click();
  await button(page,'对方承诺').click();
  await page.getByLabel('记录内容').fill('交房前修好漏水');
  await button(page,'保存记录').click();
  await button(page,'核对合同').click();
  await button(page,'生成房东沟通清单').click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('发给房东的微信文字')).toHaveValue(/首次到访.*交房前修好漏水/);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{writeText:async () => {throw Error('权限未开启');}}}));
  await button(page,'复制微信文字').click();
  await expect(dialog.getByRole('status')).toContainText('已选中文字');
  const selected=await dialog.getByLabel('发给房东的微信文字').evaluate((node: HTMLTextAreaElement) => node.selectionEnd - node.selectionStart === node.value.length);
  expect(selected).toBe(true);
  await button(page,'关闭').click();
  await saveText(page,'维修按实际支出结算。');
  await page.getByText('从看房发现选择核对问题',{exact:true}).click();
  await page.getByRole('button',{name:'用这句问维修责任'}).first().click();
  const text=await dialog.getByLabel('具体问法').inputValue();
  await expect(dialog.getByLabel('事项类别')).toHaveValue('维修责任');
  await button(page,'关闭').click();
  await expect(page.getByRole('article',{name:text})).toHaveCount(0);
  await page.getByRole('button',{name:'用这句问维修责任'}).first().click();
  await dialog.getByLabel('引用原句').fill('按实际支出结算');
  await button(page,'保存待问').click();
  await expect(page.getByRole('region',{name:'本版待核问题'}).getByRole('article',{name:text})).toBeVisible();
  await button(page,'生成房东沟通清单').click();
  await expect(dialog.getByLabel('发给房东的微信文字')).toHaveValue(/合同 V1 第 1 段.*按实际支出结算/);
  await dialog.getByLabel('发给房东的微信文字').fill('您好，请问维修费由谁承担？');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async (value: string) => { document.body.dataset.copied = value; } },
  }));
  await button(page,'复制微信文字').click();
  await expect(dialog.getByRole('status')).toContainText('已复制');
  await expect(page.locator('body')).toHaveAttribute('data-copied','您好，请问维修费由谁承担？');
});

test('混合 PDF 对比标出未读页，长段差异可展开到完整文字', async ({page}) => {
  await enterHouse(page,'核对合同');
  const longClause='甲'.repeat(320)+'附表中间有一处编号'+'乙'.repeat(320);
  await saveText(page, longClause);
  await button(page,'导入新版本').click();
  await button(page,'选择 PDF').click();
  await page.getByLabel('选择 PDF 文件').setInputFiles('tests/fixtures/contracts/partial.pdf');
  await page.getByRole('checkbox',{name:/仅核对已读取的页面/}).check();
  await button(page,'开始手动核对').click();
  await page.getByRole('button',{name:/对比合同版本/}).click();
  const diff=page.getByRole('region',{name:'合同版本对比'});
  await expect(diff).toContainText('未读第 2 页');
  const old=diff.locator('.diff-before').first();
  await old.getByRole('button',{name:'展开完整差异'}).click();
  await expect(old.locator('p')).toHaveText(longClause);
});
