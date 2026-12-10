// 场景代码静态检查（防 V4.0 那类"把 Matrix4 当 Object3D 用"的崩溃）
// 事故：多云/阴天/雨/雾天气下 createWorld 崩溃
//   Cannot read properties of undefined (reading 'toArray')
//   at InstancedMesh.setMatrixAt ← matrix 是 undefined
// 原因：云层代码里 `const dummy = new THREE.Matrix4()` 又传了 `dummy.matrix`（Matrix4 没有 .matrix），
//       而 setMatrixAt 要的就是 Matrix4 本身。晴天不建云层，所以只有非晴天才会触发。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.js')) files.push(p);
  }
};
walk(join(ROOT, 'js'));

let checks = 0, fails = 0;
const ok = (msg) => { checks++; console.log('  PASS', msg); };
const bad = (msg) => { checks++; fails++; console.log('  FAIL', msg); };

console.log('[1] Matrix4 变量不允许取 .matrix 属性');
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const rel = f.replace(ROOT + '/', '');
  // 收集所有 `const foo = new THREE.Matrix4()` 的变量名
  const names = [...src.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+THREE\.Matrix4\s*\(/g)].map(m => m[1]);
  for (const n of names) {
    const re = new RegExp('\\b' + n.replace(/[$]/g, '\\$') + '\\.matrix\\b');
    if (re.test(src)) bad(`${rel}: Matrix4 变量 ${n} 被当作 Object3D 用了 .matrix`);
  }
}
if (!fails) ok('未发现 Matrix4 变量误用 .matrix');

console.log('[2] setMatrixAt 的第二个参数不能是 .matrix 属性（Object3D 才需要 .matrix，且必须同文件声明过）');
let seen = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const rel = f.replace(ROOT + '/', '');
  for (const m of src.matchAll(/setMatrixAt\s*\(\s*[^,]+,\s*([A-Za-z_$][\w$]*)(?:\.matrix)?\s*\)/g)) {
    seen++;
    const base = m[1];
    const usesMatrixProp = m[0].includes(base + '.matrix');
    const isObj3D = new RegExp('(?:const|let|var)\\s+' + base.replace(/[$]/g, '\\$') + '\\s*=\\s*new\\s+THREE\\.Object3D').test(src)
      || new RegExp('(?:const|let|var)\\s+' + base.replace(/[$]/g, '\\$') + '\\s*=\\s*new\\s+THREE\\.Mesh').test(src);
    const isMat4 = new RegExp('(?:const|let|var)\\s+' + base.replace(/[$]/g, '\\$') + '\\s*=\\s*new\\s+THREE\\.Matrix4').test(src);
    if (usesMatrixProp && isMat4) bad(`${rel}: ${base} 是 Matrix4 却传了 ${base}.matrix`);
    if (usesMatrixProp && !isObj3D) bad(`${rel}: ${base}.matrix 未在文件内声明为 Object3D`);
    if (!usesMatrixProp && !isMat4) bad(`${rel}: ${base} 直接传入，但不是 Matrix4（可能传了 Object3D）`);
  }
}
if (!seen) bad('没有找到任何 setMatrixAt 调用（文件结构可能变了，请检查本测试是否失效）');
else ok(`检查了 ${seen} 处 setMatrixAt 调用`);

console.log('[3] instruments.js 的 roundRect 只能出现在 rr 守卫内（r23 N12）');
{
  const src = readFileSync(join(ROOT, 'js/ui/instruments.js'), 'utf8');
  const calls = [...src.matchAll(/\.roundRect\s*\(/g)].length;
  if (calls === 1 && src.includes('function rr(') && src.includes("typeof g.roundRect === 'function'"))
    ok('instruments.js 仅 rr 助手内一处 roundRect 且带 typeof 守卫');
  else bad(`instruments.js 出现 ${calls} 处 .roundRect(，应只剩 rr 助手内 1 处`);
}

console.log(`结果：${checks - fails} 通过，${fails} 失败`);
process.exit(fails ? 1 : 0);
