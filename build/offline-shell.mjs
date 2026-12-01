import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const optionalEntries = { pdf: 'pdf-browser', space: 'SpaceWorkspace', docx: 'docx-reader', ocr: 'ocr-browser' };
const publicFiles = ['app.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const digest = bytes => createHash('sha256').update(bytes).digest('base64');

function emitOfflineBuild(_options, output) {
  // Follow Rollup's static imports. Lazy readers, workers and their styles belong to their own download.
  const groups = {};
  const collect = (file, files) => {
    if (files.has(file)) return;
    files.add(file);
    const chunk = output[file];
    if (chunk?.type !== 'chunk') return;
    for (const asset of [...chunk.imports, ...chunk.referencedFiles,
      ...chunk.viteMetadata.importedAssets, ...chunk.viteMetadata.importedCss]) collect(asset, files);
  };
  const chunks = Object.values(output).filter(item => item.type === 'chunk');
  for (const [group, module] of Object.entries(optionalEntries)) {
    const entry = chunks.find(chunk => chunk.facadeModuleId?.endsWith('/src/' + module + (group === 'space' ? '.tsx' : '.ts')));
    if (!entry) continue;
    const files = new Set();
    collect(entry.fileName, files);
    if (group === 'ocr') for (const name of Object.keys(output)) if (name.startsWith('ocr/') || /^assets\/ocr-worker-/.test(name)) files.add(name);
    if (group === 'pdf') files.add('pdfjs-licenses.txt');
    if (group === 'docx' && output['docx-licenses.txt']) files.add('docx-licenses.txt');
    groups[group] = files;
  }
  const core = new Set(publicFiles);
  for (const html of ['index.html', 'demo.html']) {
    core.add(html);
    // Vite's two identical entry modules can share a chunk that isn't marked isEntry.
    for (const [, path] of String(output[html].source).matchAll(/(?:src|href)="(?:\.\/)?([^":?#]+)"/g)) {
      if (output[path]) collect(path, core);
    }
  }
  const demo = chunks.find(chunk => chunk.facadeModuleId?.endsWith('/src/demo-seed.ts'));
  if (demo) collect(demo.fileName, core);
  for (const [group, files] of Object.entries(groups)) groups[group] = [...files].filter(name => !core.has(name)).sort();
  const integrity = {};
  for (const file of new Set([...core, ...Object.values(groups).flat()])) {
    const item = output[file];
    const bytes = item ? (item.type === 'chunk' ? item.code : item.source) : readFileSync(new URL('../public/' + file, import.meta.url));
    integrity[file] = 'sha256-' + digest(bytes);
  }
  const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8');
  const version = createHash('sha256').update(JSON.stringify({ groups, integrity })).update(worker).digest('hex').slice(0, 16);
  // A tab identifies its HTML release even when only fixed-name engine data changed.
  for (const html of ['index.html', 'demo.html']) {
    output[html].source = String(output[html].source).replace('</head>', '<meta name="jujian-release" content="' + version + '" /></head>');
    integrity[html] = 'sha256-' + digest(output[html].source);
  }
  const manifest = JSON.stringify({ core: [...core].sort(), groups, integrity });
  this.emitFile({ type: 'asset', fileName: 'offline-resources-' + version + '.json', source: manifest });
  const constants = JSON.stringify({ version, manifestHash: 'sha256-' + digest(manifest) });
  this.emitFile({ type: 'asset', fileName: 'sw.js', source: 'const build = ' + constants + ';\n' + worker });
}

export function offlineShell() {
  return {
    name: 'jujian-offline-shell',
    apply: 'build',
    enforce: 'post',
    // Vite adds dynamic-import preload references in its own generateBundle hook. Hash the final bytes.
    generateBundle: { order: 'post', handler: emitOfflineBuild },
  };
}
