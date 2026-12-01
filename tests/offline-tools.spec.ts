import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import type { AddressInfo } from 'node:net';

async function fixtureServer(requireSession = false) {
  const prefix = '/homes/';
  const blocked = new Set<string>();
  const assets = new Map<string, Buffer>();
  for (const file of await readdir('dist', { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const path = resolve(file.parentPath, file.name);
    assets.set(path.slice(resolve('dist').length + 1), await readFile(path));
  }
  const types: Record<string, string> = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
    '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url!, 'http://localhost');
    const path = url.pathname.slice(prefix.length) || 'index.html';
    requests.push(path);
    if (requireSession && !request.headers.cookie?.includes('test-session=owner')) { response.writeHead(401).end(); return; }
    const data = assets.get(path);
    if (blocked.has(path)) response.writeHead(503).end();
    else if (data && url.pathname.startsWith(prefix)) response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }).end(data);
    else response.writeHead(404).end();
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return { url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + prefix, assets, blocked, requests,
    close: () => { server.closeAllConnections(); server.close(); } };
}

test('子目录核心可独立离线重开，可选 PDF 下载失败可重试且缓存排除私密请求', async ({ page, context }) => {
  const server = await fixtureServer(true);
  try {
    await context.addCookies([{name:'test-session',value:'owner',url:server.url}]);
    const reader = [...server.assets.keys()].find(name => /pdf-browser-.*\.js$/.test(name))!;
    server.blocked.add(reader);
    await page.goto(server.url);
    await page.getByText('离线与安装', { exact: true }).click({ timeout: 3000 });
    await expect(page.getByText('看房记录和手动合同核对已可离线打开。')).toBeVisible();
    const list = [...server.assets.entries()].find(([name]) => /^offline-resources-.*\.json$/.test(name))!;
    const build: { groups: Record<string, string[]> } = JSON.parse(list[1].toString());
    expect(Object.keys(build.groups).sort()).toEqual(['docx', 'ocr', 'pdf', 'space']);
    for (const asset of Object.values(build.groups).flat()) expect(server.requests).not.toContain(asset);
    await context.setOffline(true);
    await page.goto(server.url + 'demo.html?offline=1');
    await expect(page.locator('.archive-entry')).toHaveCount(10);
    await page.getByRole('link', { name: '打开我的档案' }).click();
    await expect(page.getByRole('button', { name: '开始看房', exact: true })).toBeVisible();
    await page.getByText('离线与安装', { exact: true }).click();
    await expect(page.getByText('当前离线，联网后可准备。').first()).toBeVisible();
    await context.setOffline(false);
    const prepare = page.getByRole('button', { name: '准备 PDF 离线资源', exact: true });
    await prepare.click();
    await expect(page.getByText('PDF 离线资源准备失败。请检查网络和本机可用空间后重试。')).toBeVisible();
    server.blocked.clear();
    await page.getByRole('button', { name: '重试准备 PDF 离线资源' }).click();
    await expect(page.getByText('PDF 已可离线使用。')).toBeVisible();
    const privateFiles = ['api/analysis', 'house/abc/photo', 'backup.json', 'assets/user-document.pdf'];
    for (const name of privateFiles) server.assets.set(name, Buffer.from('synthetic user material'));
    expect(await page.evaluate(paths => Promise.all(paths.map(async path => (await fetch(path)).ok)), privateFiles))
      .toEqual(privateFiles.map(() => true));
    const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async k =>
      (await (await caches.open(k)).keys()).map(r => r.url)))).flat());
    expect(privateFiles.every(name => !cached.includes(server.url + name))).toBe(true);
    const manifest = await page.evaluate(async () => {
      const url = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href;
      const data = await (await fetch(url)).json();
      return { ...data, start: new URL(data.start_url, url).href, resolvedScope: new URL(data.scope, url).href };
    });
    expect(manifest.start).toBe(server.url);
    expect(manifest.resolvedScope).toBe(server.url);
    expect(manifest.icons.map((icon: {sizes: string}) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    await page.getByRole('button', { name: '添加到主屏幕' }).click();
    await expect(page.getByText(/浏览器菜单|分享菜单|微信右上角/).first()).toBeVisible();
  } finally { server.close(); }
});

test('新版可推迟，另开新版时旧标签保留输入和已经准备的旧资源', async ({ page, context }) => {
  const server = await fixtureServer();
  try {
    await page.goto(server.url);
    const panel = page.locator('.offline-footer details');
    await panel.locator('summary').click();
    await panel.getByRole('button', { name: '准备 空间布置 离线资源' }).click();
    await expect(panel.getByText('空间布置 已可离线使用。')).toBeVisible();
    const oldRelease = await page.locator('meta[name=jujian-release]').getAttribute('content');
    const oldSpace = [...server.assets.keys()].find(name => /assets\/SpaceWorkspace-.*\.js$/.test(name))!;
    const original = server.assets.get(oldSpace)!.toString();
    const editor = await context.newPage();
    await editor.goto(server.url);
    await editor.getByRole('button', { name: '开始看房', exact: true }).click();
    await editor.getByLabel('房源简称').fill('未保存的门牌');

    // Produce a genuine second release with different entry / lazy chunk hashes; remove the old build from the origin.
    const { build } = await import('vite');
    const result = await build({ logLevel: 'silent', build: { write: false }, plugins: [{
      name: 'test-second-release',
      enforce: 'pre',
      transform(source, id) {
        if (id.endsWith('/src/SpaceWorkspace.tsx')) return source.replaceAll('空间布置工作台', '空间布置工作台新版');
      },
    }] });
    const bundle = Array.isArray(result) ? result[0] : result;
    if (!('output' in bundle)) throw new Error('Second build did not produce assets');
    for (const file of server.assets.keys()) if (file.startsWith('assets/') || file.startsWith('offline-resources-')) server.assets.delete(file);
    for (const entry of bundle.output) server.assets.set(entry.fileName, Buffer.from(entry.type === 'chunk' ? entry.code : entry.source));
    expect(server.assets.has(oldSpace)).toBe(false);
    await page.evaluate(() => navigator.serviceWorker.ready.then(r => r.update()).then(() => true));
    const notice = page.getByRole('complementary', { name: '版本更新' });
    await expect(notice.getByRole('button', { name: '启用新版' })).toBeVisible();
    await notice.getByRole('button', { name: '稍后处理' }).click();
    await expect(notice).toHaveCount(0);
    await expect(editor.getByLabel('房源简称')).toHaveValue('未保存的门牌');
    await panel.getByRole('button', { name: '启用新版' }).click();
    const opened = context.waitForEvent('page');
    await panel.getByRole('link', { name: '在新标签打开新版' }).click();
    const newest = await opened;
    await newest.waitForLoadState();
    expect(await newest.locator('meta[name=jujian-release]').getAttribute('content')).not.toBe(oldRelease);
    await expect(editor.getByLabel('房源简称')).toHaveValue('未保存的门牌');
    await context.setOffline(true);
    expect(await page.evaluate(path => fetch(path).then(r => r.text()), oldSpace)).toBe(original);
    await editor.close();
    await page.close();
    await newest.reload();
    await newest.getByText('离线与安装', { exact: true }).click();
    await expect(newest.getByText('看房记录和手动合同核对已可离线打开。')).toBeVisible();
    await expect.poll(() => newest.evaluate(suffix => caches.keys().then(keys => keys.some(key => key.endsWith(':' + suffix))), oldRelease)).toBe(false);
  } finally { server.close(); }
});

test('离线启动下载中断后可重试，尚未准备空间布置时能回到原房档案', async ({ page, context }) => {
  const server = await fixtureServer();
  try {
    server.blocked.add('apple-touch-icon.png');
    await page.goto(server.url + 'demo.html');
    const panel = page.locator('.offline-footer details');
    await panel.locator('summary').click();
    await expect(panel.getByRole('button', { name: '重新准备离线启动' })).toBeVisible();
    server.blocked.clear();
    await panel.getByRole('button', { name: '重新准备离线启动' }).click();
    await expect(panel.getByText('看房记录和手动合同核对已可离线打开。')).toBeVisible();
    const room = page.getByRole('group', { name: '新桥巷 201', exact: true });
    await context.setOffline(true);
    await room.getByRole('button', { name: '空间布置' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '空间布置 尚未准备' })).toBeVisible();
    await page.getByRole('button', { name: '返回房屋档案' }).click();
    await expect(room).toBeVisible();
    await context.setOffline(false);
    await room.getByRole('button', { name: '空间布置' }).click();
    await expect(page.frameLocator('iframe[title="空间布置工作台"]').getByRole('button', { name: '3D 视图' })).toBeVisible();
  } finally { server.close(); }
});

test('微信内打开时展示外部浏览器入口，安装完成后的状态可见', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, userAgent: 'Mozilla/5.0 (iPhone) MicroMessenger/8' });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await page.getByText('离线与安装', { exact: true }).click();
    await page.getByRole('button', { name: '添加到主屏幕' }).click();
    await expect(page.getByText('从微信右上角菜单选择在浏览器中打开，再添加到主屏幕。')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(page.getByText('居间已添加到主屏幕。')).toBeVisible();
  } finally { await context.close(); }
});
