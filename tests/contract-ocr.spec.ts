import { readFile } from 'node:fs/promises';
import { prepareOffline } from './prepare-offline';
import { syntheticWord } from './word-fixture';
import { expect, test, type Page } from '@playwright/test';

async function blankContract(page: Page) {
  await page.goto('/');
  await page.getByText('已经拿到合同？', { exact: true }).click();
  await page.getByRole('button', { name: '核对合同', exact: true }).click();
  await page.getByLabel('房源简称').fill('合成纸合同');
  await page.getByRole('button', { name: '建立档案', exact: true }).click();
}

// Construct a single-page PDF from the fixed synthetic print sample, without a text layer.
function scannedPdf(jpeg: Buffer) {
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  function object(number: number, data: Buffer | string) {
    offsets.push(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    chunks.push(Buffer.from(number + ' 0 obj\n'), Buffer.from(data), Buffer.from('\nendobj\n'));
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
  object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 575 145] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>');
  object(4, Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width 1150 /Height 290 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
    jpeg.length + ' >>\nstream\n'), jpeg, Buffer.from('\nendstream')]));
  const draw = 'q 575 0 0 145 0 0 cm /Photo Do Q\n';
  object(5, '<< /Length ' + draw.length + ' >>\nstream\n' + draw + 'endstream');
  const start = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  chunks.push(Buffer.from('xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n'));
  return Buffer.concat(chunks);
}

for (const mode of ['合同图片', '扫描 PDF'] as const) {
  test(mode + '使用本机中文 OCR，逐字校对后才可保存并回到版本原文', async ({ page, context }) => {
    test.setTimeout(90_000);
    const sends: string[] = [];
    context.on('request', req => { if (req.method() !== 'GET' || !req.url().startsWith('http://127.0.0.1:') && !req.url().startsWith('blob:') && !req.url().startsWith('data:')) sends.push(req.url()); });
    await blankContract(page);
    const jpeg = await readFile('tests/fixtures/contracts/printed-rent.jpg');
    if (mode === '扫描 PDF') {
      await prepareOffline(page, 'PDF');
      await prepareOffline(page, '文字识别');
      await context.setOffline(true);
      await page.reload();
    }
    if (mode === '合同图片') {
      await page.getByRole('button', { name: '纸质或图片' }).click();
      await page.getByLabel('选择合同图片').setInputFiles({ name: '合成合同.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    } else {
      await page.getByRole('button', { name: '选择 PDF', exact: true }).click();
      await page.getByLabel('选择 PDF 文件').setInputFiles({ name: '合成扫描.pdf', mimeType: 'application/pdf', buffer: scannedPdf(jpeg) });
      await page.getByRole('button', { name: '校对第 1 页扫描图像' }).click();
    }
    const start = page.getByRole('button', { name: '开始手动核对' });
    await expect(start).toBeDisabled();
    await page.getByRole('button', { name: '在本机识别此页文字' }).click();
    const text = page.getByRole('textbox', { name: '校对文字', exact: true });
    await expect.poll(async () => (await text.inputValue()).replace(/\s/g, ''), { timeout: 60_000 }).toContain('租金每月2500元');
    await expect(start).toBeDisabled();
    await text.fill('租金每月 2500 元。\n押金一个月。');
    await page.getByRole('checkbox', { name: '已逐字对照第 1 页原件' }).check();
    await page.getByRole('button', { name: '采用本页校对文字' }).click();
    await start.click();
    await expect(page.getByRole('combobox', { name: '合同版本', exact: true })).toBeVisible();
    await expect(page.getByText(/第 1 页为人工校对文字/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /下载原件/ }).first()).toBeVisible();
    expect(sends).toEqual([]);
  });
}

test('Word 离线读出修订与表格，确认节选范围后保留原件和出处', async ({ page, context }) => {
  await blankContract(page);
  await prepareOffline(page, 'Word');
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: '选择 Word', exact: true }).click();
  const file = syntheticWord();
  await page.getByLabel('选择 Word 文件').setInputFiles({ name: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
  await expect(page.getByText(/文档含修订/)).toBeVisible();
  const preview = page.getByRole('combobox', { name: '预览段落' });
  await preview.selectOption({ index: 2 });
  await expect(page.getByRole('textbox', { name: '提取的原文' })).toHaveValue('六月二日');
  const start = page.getByRole('button', { name: '开始手动核对' });
  await expect(start).toBeDisabled();
  await page.getByRole('checkbox', { name: '仅核对已读取的正文与表格段落' }).check();
  await start.click();
  await expect(page.getByRole('link', { name: '下载原件 · 签约稿.docx' }).first()).toBeVisible();
  await page.getByRole('button', { name: '新建待问' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('原文位置').selectOption({ label: '表 1 · 行 1 · 列 2 · 第 1 段 · 六月二日' });
  await expect(dialog.getByRole('textbox', { name: '可选择的合同原文' })).toHaveValue('六月二日');
});
