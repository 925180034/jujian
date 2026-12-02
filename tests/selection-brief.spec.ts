import {expect,test} from '@playwright/test';

test('匿名选房分析经预览确认才出站，返回的重点回到本机事实',async({page})=>{
  const sent:Record<string,unknown>[]=[];
  await page.route('**/api/selection-analysis',async route=>{
    if(route.request().method()==='GET') return route.fulfill({json:{available:true,provider:'模拟模型',model:'试验',
      retention:'测试环境仅使用合成资料。',policyVersion:'local-test',policyUrl:'https://example.com/privacy'}});
    const body=route.request().postDataJSON();
    sent.push(body);
    await route.fulfill({json:{requestId:body.requestId,topics:['quiet']}});
  });
  await page.goto('/demo.html');
  await page.getByRole('navigation',{name:'移动端导航'}).getByRole('button',{name:'选房',exact:true}).click();
  await page.getByRole('button',{name:'用 AI 梳理取舍'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText('查看将发送的完整内容').click();
  await expect(dialog.locator('pre')).toContainText('H1');
  expect(sent).toHaveLength(0);
  await dialog.getByRole('button',{name:'确认发送匿名摘要'}).click();
  await expect(dialog.getByText('AI 选出的比较重点')).toBeVisible();
  await expect(dialog).toContainText('南苑 502');
  await expect(dialog).toContainText('公交车');
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toMatch(/南苑|新桥巷|公交车|卧室|houseId/);
});

test('切换季节试算窗户日照，保存窗户条件后能在本房重开',async({page})=>{
  await page.goto('/demo.html');
  await page.getByRole('group',{name:'桂花里 320'}).getByRole('button',{name:'居住体验与复看'}).click();
  await page.getByText('窗户日照试算',{exact:true}).click();
  await page.getByLabel('城市参考坐标').selectOption('北京');
  await page.getByLabel('窗户朝向').selectOption('180');
  await page.getByLabel('窗外视野').selectOption('wall');
  await page.getByLabel('窗至对面楼墙距离（米）').fill('10');
  await page.getByLabel('楼顶高出窗中心（米）').fill('6');
  await page.getByLabel('北京时间').fill('12:00');
  await page.getByLabel('试算日期').fill('2026-12-21');
  await expect(page.getByText(/这个时刻可能被遮挡/)).toBeVisible();
  await page.getByLabel('试算日期').fill('2026-06-21');
  await expect(page.getByText(/这个时刻可能有直射光/)).toBeVisible();
  await page.getByRole('button',{name:'保存本房窗户条件'}).click();
  await expect(page.getByText('这套房的窗户条件已保存。')).toBeVisible();
  await page.reload();
  await page.getByText('窗户日照试算',{exact:true}).click();
  await expect(page.getByLabel('窗至对面楼墙距离（米）')).toHaveValue('10');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
