import { expect, test } from '@playwright/test';

test('手机选房保留明确的候选范围和可改的偏好，能试算通勤并到同一套房复看', async ({page})=>{
  await page.goto('/');
  const nav=page.getByRole('button',{name:'选房',exact:true});
  await nav.click();
  await expect(page.getByRole('heading',{name:'选房对比',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'开始看房',exact:true}).click();
  for(const [i,name] of ['最早房','朝南房','朝北房','近站房'].entries()) {
    if(i) await page.getByRole('button',{name:'新建房屋',exact:true}).click();
    await page.getByLabel('房源简称').fill(name);
    await page.getByRole('button',{name:'建立档案'}).click();
    await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  }
  await nav.click();
  const scope=page.getByRole('group',{name:'选择参与比较的房源'});
  await expect(scope.locator('input:checked')).toHaveCount(3);
  await page.getByRole('button',{name:'调整候选（另有 1 套）'}).click();
  await expect(scope.getByLabel('最早房')).not.toBeChecked();
  await scope.getByLabel('最早房').check();
  await expect(page.locator('.selection-card')).toHaveCount(4);
  await page.getByRole('button',{name:'设置找房需求'}).click();
  await page.getByText('做几道生活取舍题',{exact:true}).click();
  await page.getByRole('button',{name:'每天少通勤 40 分钟'}).click();
  await page.getByRole('button',{name:'跳过此题'}).click();
  await page.getByRole('button',{name:'将这些选择加入「尽量满足」'}).click();
  await page.getByLabel('单程通勤上限（分钟）').fill('60');
  await page.getByRole('button',{name:'保存找房需求'}).click();
  await expect(page.getByText('找房需求已保存到本机。')).toBeVisible();

  await page.getByText('房租与通勤的取舍',{exact:true}).click();
  const selectA=page.getByLabel('从哪套房出发'), selectB=page.getByLabel('换到哪套房');
  await selectA.selectOption({label:'朝南房'});
  await selectB.selectOption({label:'近站房'});
  await page.getByLabel('朝南房月租（元）').fill('2500');
  await page.getByLabel('近站房月租（元）').fill('2900');
  await page.getByLabel('朝南房单程（分钟）').fill('55');
  await page.getByLabel('近站房单程（分钟）').fill('25');
  await expect(page.getByText('节省 22 小时',{exact:true})).toBeVisible();
  await expect(page.getByText('节省 11 天',{exact:true})).toBeVisible();

  for (const name of ['最早房','朝南房','朝北房']) await scope.getByLabel(name).uncheck();
  await page.getByRole('button',{name:'打开 30 分钟复看计划'}).click();
  await expect(page.getByRole('heading',{name:'30 分钟怎么用'})).toBeVisible();
  await nav.click();
  await expect(page.locator('.selection-card')).toHaveCount(1);
  await expect(page.locator('.selection-card h3')).toHaveText('近站房');
  await page.reload();
  await expect(page.locator('.selection-card')).toHaveCount(1);
  await page.getByRole('button',{name:'修改需求'}).click();
  await expect(page.getByLabel('单程通勤上限（分钟）')).toHaveValue('60');
  await expect(page.getByRole('group',{name:'尽量满足',exact:true}).getByLabel('少花通勤时间')).toBeChecked();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await scope.getByLabel('近站房').uncheck();
  await page.reload();
  await expect(scope.locator('input:checked')).toHaveCount(0);
  await expect(page.locator('.selection-card')).toHaveCount(0);
});
