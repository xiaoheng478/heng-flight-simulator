// HENG FLIGHT SIMULATOR — 输入控制器单测（r22 新增）
// 覆盖 H2 回归：resetAll 必须连按键状态一起清——失焦/切后台时 keyup 会被
// 系统吞掉，若 keys 里还留着 's'，恢复后 update() 会继续按住舵面。
// 运行：node tests/input.test.mjs
import assert from 'node:assert/strict';
import { InputController } from '../js/input.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log(`  PASS ${name}`); }
  catch (e) { fail++; console.log(`  FAIL ${name} · ${e.message}`); }
}
const ev = (type, key) => ({ type, key, target: null, preventDefault() {} });

console.log('[1] resetAll 清按键（H2 回归）');
t("按住 's' 后 elevator 应建立", () => {
  const ic = new InputController();
  ic.keyEvent(ev('keydown', 's'));
  for (let i = 0; i < 60; i++) ic.update(1 / 60);
  assert.ok(ic.ctl.elevator > 0.9, `elevator=${ic.ctl.elevator}`);
});
t("resetAll('blur') 后 elevator 归零且不再回升", () => {
  const ic = new InputController();
  ic.keyEvent(ev('keydown', 's'));           // 失焦前按住拉杆键
  for (let i = 0; i < 60; i++) ic.update(1 / 60);
  assert.ok(ic.ctl.elevator > 0.9, `前置 elevator=${ic.ctl.elevator}`);
  ic.resetAll('blur');                        // 失焦：keyup 被系统吞掉，永远不会来
  for (let i = 0; i < 60; i++) ic.update(1 / 60);
  assert.equal(ic.ctl.elevator, 0);
  assert.deepEqual(ic.keys, {});
});
t('resetAll 不清油门（有意保持），但油门不再继续涨', () => {
  const ic = new InputController();
  ic.keyEvent(ev('keydown', 'Shift'));
  for (let i = 0; i < 60; i++) ic.update(1 / 60);
  const th = ic.ctl.throttle;
  assert.ok(th > 0.3, `throttle=${th}`);
  ic.resetAll('pause');
  assert.equal(ic.ctl.throttle, th);
  for (let i = 0; i < 60; i++) ic.update(1 / 60);
  assert.equal(ic.ctl.throttle, th);
});

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
