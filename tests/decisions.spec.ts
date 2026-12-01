import {expect,test} from '@playwright/test';

test('手机从现场指引标记硬伤，保存费用，再把两套房放在同一张对照表里',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'开始看房',exact:true}).click();
  await page.getByLabel('房源简称').fill('竹园东侧'); await page.getByRole('button',{name:'建立档案'}).click();
  await page.getByText('怎么查、发现异常怎么问').click();
  await expect(page.getByText(/征得同意后放水/)).toBeVisible();
  await page.getByText('标记影响选房的硬伤').click();
  await page.getByLabel('硬伤说明').fill('厨房水槽渗水'); await page.getByRole('button',{name:'保存硬伤'}).click();
  await expect(page.getByText('已标记硬伤 · 厨房水槽渗水')).toBeVisible();
  await page.getByRole('button',{name:'记一条',exact:true}).click();
  await page.getByLabel('记录内容').fill('房东说月租2500元。'); await page.getByRole('button',{name:'保存记录'}).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('button',{name:'新建房屋',exact:true}).click();
  await page.getByLabel('房源简称').fill('竹园西侧'); await page.getByRole('button',{name:'建立档案'}).click();
  await page.getByRole('button',{name:'切换房屋'}).click();
  const east=page.getByRole('group',{name:'竹园东侧'});
  await east.getByText('更多操作').click();
  await east.getByRole('button',{name:'填写房屋费用'}).click();
  await page.getByRole('button',{name:'填入月租（元）'}).click();
  await expect(page.getByLabel('月租（元）',{exact:true})).toHaveValue('2500');
  await page.getByLabel('物业费（元/月）').fill('180');
  await page.getByRole('button',{name:'保存房屋费用'}).click();
  await expect(east).toContainText('已知月支出 ¥2,680');
  await page.getByRole('button',{name:'房源对比'}).click();
  const row=page.getByRole('row',{name:/现场硬伤/});
  await expect(row).toContainText('厨房水槽渗水'); await expect(row).toContainText('尚无标记');
  await expect(page.getByRole('row',{name:/月支出/})).toContainText('2,680');
  await expect(page.getByRole('row',{name:/月支出/})).toContainText('月支出待补');
  await expect(page.getByText(/套中，月支出最低/)).toHaveCount(0);
  const dialog=page.getByRole('dialog');
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});

test('初始模拟档案清楚区分近似房名，报价和用量会改变月支出排序',async({page})=>{
  await page.goto('/demo.html');
  await expect(page.getByRole('group',{name:'桂花里 302'})).toContainText(/退押金/);
  await expect(page.getByRole('group',{name:'桂花里 320'})).toContainText(/退押金/);
  await page.getByRole('button',{name:'房源对比'}).click();
  const select=page.getByLabel('第一套房源');
  await select.selectOption({label:'桂花里 302'});
  await page.getByLabel('第二套房源').selectOption({label:'桂花里 320'});
  const month=page.getByRole('row',{name:/月支出/});
  await expect(month).toContainText('2,666'); await expect(month).toContainText('2,768');
  await expect(page.getByRole('row',{name:/电费计价/})).toContainText('商业');
});
