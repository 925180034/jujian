import {readFile} from 'node:fs/promises';
import {test,expect,type Page} from '@playwright/test';

const button = (page:Page,name:string) => page.getByRole('button',{name,exact:true});
async function begin(page:Page) {
  await page.goto('/');
  await button(page,'开始看房').click();
  await page.getByLabel('房源简称').fill('汀兰测试房');
  await button(page,'建立档案').click();
}
test('速记核对、加密导出、错误口令重试与日历文件可从手机界面完成',async({page,browser},info)=>{
  await page.setViewportSize({width:390,height:844});
  await begin(page);
  await button(page,'现场速记').click();
  await page.getByLabel('现场原话').fill('房东说空调自然损坏他修，物业费每月180元租客出。');
  await button(page,'拆分并核对').click();
  await expect(page.getByLabel('记录分类').first()).toHaveValue('对方承诺');
  await expect(page.getByLabel('记录分类').last()).toHaveValue('现场观察');
  await button(page,'确认保存 2 条').click();
  await button(page,'房屋档案').click();
  await page.getByText('更多操作',{exact:true}).click();
  await button(page,'备份与导出').click();
  await page.getByText('添加日历提醒',{exact:true}).click();
  await page.getByLabel('日期与本地时间').fill('2027-06-05T09:30');
  await button(page,'生成日历文件').click();
  const calendar = page.waitForEvent('download');
  await page.getByRole('link',{name:'保存 .ics 到日历'}).click();
  const ics = info.outputPath('提醒.ics');
  await (await calendar).saveAs(ics);
  expect(await readFile(ics,'utf8')).toContain('DTSTART:20270605T093000');
  await page.getByLabel('用密码加密备份').check();
  await page.getByLabel('设置备份密码').fill('portable-backup');
  await page.getByLabel('重复备份密码').fill('portable-backup');
  const downloading = page.waitForEvent('download');
  await button(page,'下载完整备份').click();
  const path = info.outputPath('加密.jujian');
  await (await downloading).saveAs(path);
  const ctx = await browser.newContext();
  try {
    const next = await ctx.newPage();
    await next.goto(new URL('/',page.url()).href);
    await button(next,'房屋档案').click();
    await button(next,'恢复备份').click();
    await next.getByLabel('选择 .jujian 备份文件').setInputFiles(path);
    await next.getByLabel('解锁密码').fill('incorrect');
    await button(next,'解锁并查看备份').click();
    await expect(next.getByRole('alert')).toContainText('无法解锁');
    await expect(button(next,'恢复这套房屋')).toHaveCount(0);
    await next.getByLabel('解锁密码').fill('portable-backup');
    await button(next,'解锁并查看备份').click();
    await expect(next.getByText(/2 条现场记录/)).toBeVisible();
    await button(next,'恢复这套房屋').click();
    await expect(next.getByRole('group',{name:'汀兰测试房',exact:true})).toBeVisible();
  } finally {await ctx.close();}
});

test('从入住清单保存的现场与读数能在退租清单中同位置对照',async({page})=>{
  await begin(page);
  await button(page,'房屋档案').click();
  await button(page,'租房步骤').click();
  for (const [phase,period,action] of [['刚刚入住','入住','打开交接清单'],['即将退租','退租','打开退租清单']]) {
    await page.getByRole('button',{name:/^切换租房阶段/}).click();
    await button(page,phase).click();
    await button(page,action).click();
    if (period === '退租') await expect(page.getByText(/水表 20 m³/)).toBeVisible();
    await page.getByText('添加'+period+'留档',{exact:true}).click();
    await page.getByLabel('位置或项目').fill('厨房');
    await page.getByLabel('水表读数（m³）').fill(period==='入住'?'20':'57');
    await button(page,'保存'+period+'留档').click();
    await expect(page.getByText('已保存'+period+'留档。')).toBeVisible();
    if (period === '退租') {
      await expect(page.getByText(/水表 57 m³/)).toBeVisible();
      await expect(page.getByText(/水表变化 37 m³/)).toBeVisible();
    }
    await button(page,'关闭').click();
  }
});

test('浏览器听写在用户同意后启动，可以结束、校对和保存',async({page})=>{
  await page.addInitScript(()=>{
    class SimulatedSpeech {
      onend?:()=>void;
      onresult?:(event:unknown)=>void;
      start(){this.onresult?.({results:[{isFinal:true,0:{transcript:'房东说空调自然损坏他修。'}}]});}
      stop(){this.onend?.();}
      abort(){this.onend?.();}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:SimulatedSpeech});
  });
  await begin(page);
  await button(page,'现场速记').click();
  await expect(page.getByLabel('现场原话')).toHaveValue('');
  await button(page,'同意并开始听写').click();
  await expect(page.getByLabel('现场原话')).toHaveValue('房东说空调自然损坏他修。');
  await button(page,'结束听写').click();
  await button(page,'拆分并核对').click();
  await expect(page.getByLabel('谁说的')).toHaveValue('房东');
  await button(page,'确认保存 1 条').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
