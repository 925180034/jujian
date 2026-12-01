import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { pasteContract } from '../src/contract-input.ts';
import { extractPdf } from '../src/pdf-reader.ts';

const assets = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));
const pdfOptions = { cMapUrl: assets + 'cmaps/', standardFontDataUrl: assets + 'standard_fonts/' };

async function fixture(name: string) {
  const file = await readFile(new URL('./fixtures/contracts/' + name + '.pdf', import.meta.url));
  return new File([file], name + '.pdf', { type: 'application/pdf' });
}

test('粘贴原文按非空段定位，保留句内外的空格、换行前文本与标点', () => {
  const text = '　空调  维修由谁付？\r\n\n签字后，押金为 2500 元。 ';
  const draft = pasteContract(text);
  assert.equal(draft.scope, 'excerpt');
  assert.deepEqual(draft.segments.map(segment => segment.text), ['　空调  维修由谁付？', '签字后，押金为 2500 元。 ']);
  assert.equal(new Set(draft.segments.map(segment => segment.id)).size, 2);
  assert.deepEqual(pasteContract(text).segments, draft.segments);
  assert.equal(pasteContract(text, 'full').scope, 'full');
  assert.deepEqual(pasteContract(' \n　\n').segments, []);
});

test('逐页读取中文文本型 PDF，保留文件及来源页', async () => {
  const input = await fixture('full');
  const result = await extractPdf(input, new AbortController().signal, pdfOptions);
  assert.equal(result.originalFile, input);
  assert.equal(result.filename, 'full.pdf');
  assert.equal(result.scope, 'excerpt');
  assert.equal(result.pageCount, 2);
  assert.deepEqual(result.failedPages, []);
  assert.deepEqual(result.segments.map(({ page, text }) => [page, text]), [
    [1, '每月租金为 2500 元。'], [2, '空调自然损坏由出租人维修。'],
  ]);
});

test('混合 PDF 保留读到的第 1、3 页，单列中间的扫描页', async () => {
  const result = await extractPdf(await fixture('partial'), new AbortController().signal, pdfOptions);
  assert.equal(result.scope, 'partial');
  assert.equal(result.pageCount, 3);
  assert.deepEqual(result.segments.map(segment => segment.page), [1, 3]);
  assert.deepEqual(result.failedPages?.map(failure => failure.page), [2]);
  assert.match(result.failedPages![0].reason, /扫描|图像/);
});

test('纯扫描 PDF 显示哪些页无文字，并保留空的可读范围', async () => {
  const result = await extractPdf(await fixture('scan'), new AbortController().signal, pdfOptions);
  assert.equal(result.segments.length, 0);
  assert.equal(result.failedPages![0].page, 1);
});

test('正文为图像但能提取页码时仍逐页报告未读正文', async () => {
  const result = await extractPdf(await fixture('numbered-scans'), new AbortController().signal, pdfOptions);
  assert.deepEqual(result.segments, []);
  assert.deepEqual(result.failedPages?.map(entry => entry.page), [1, 2, 3, 4, 5]);
  for (const entry of result.failedPages!) assert.match(entry.reason, /仅.*页码/);
});

test('加密和损坏的文件给出各自的恢复原因', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(extractPdf(await fixture('encrypted'), signal, pdfOptions), /加密/);
  const invalid = new File(['This file is not a PDF.'], 'broken.pdf');
  await assert.rejects(extractPdf(invalid, signal, pdfOptions), /损坏|格式/);
});

test('取消正在读取的文件后不会返回过期材料', async () => {
  const controller = new AbortController();
  const pending = extractPdf(await fixture('partial'), controller.signal, pdfOptions, () => controller.abort());
  await assert.rejects(pending, { name: 'AbortError' });
});
