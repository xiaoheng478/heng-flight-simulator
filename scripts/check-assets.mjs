// 静态工程自检：检查 index.html / 模块 import 引用的文件是否都存在
// 目的：任何一处路径写错都会在 CI 里立刻失败，而不是等到线上白屏
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(new URL(import.meta.url).pathname), '..');
let bad = 0;
const fail = (m) => { console.error('  MISSING ' + m); bad++; };

const html = readFileSync(resolve(root, 'index.html'), 'utf8');
for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
  const p = m[1];
  if (/^(https?:|data:)/.test(p)) continue;
  if (!existsSync(resolve(root, p))) fail('index.html → ' + p);
}

function walk(dir) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) { if (f.name !== 'lib') walk(resolve(dir, f.name)); continue; }
    if (!f.name.endsWith('.js')) continue;
    const file = resolve(dir, f.name);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      const target = resolve(dirname(file), spec);
      if (!existsSync(target)) fail(file.replace(root + '/', '') + ' → ' + spec);
    }
  }
}
walk(resolve(root, 'js'));
console.log(bad === 0 ? '静态自检通过：所有引用文件存在' : `静态自检失败：${bad} 处缺失`);
if (bad) process.exitCode = 1;
