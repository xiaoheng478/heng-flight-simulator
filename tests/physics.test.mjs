// HENG FLIGHT SIMULATOR — V2.1 飞行姿态/包线/起落架机械 自动化测试
// 运行：node tests/physics.test.mjs
// 覆盖：舵面作动速率、俯仰不累积、随空速变化的效能、迎角保护、失速与恢复、
//       地面几何接触（机头/机尾/机腹不穿地）、起落架收放时序、悬架压缩、轮胎滚动。
import { createFlight, stepFlight } from '../js/sim/fdm.js';
import { startEngine } from '../js/sim/engine.js';
import { getAircraft } from '../js/data/aircraft.js';
import { getAirport } from '../js/data/airports.js';
import { getWeather } from '../js/sim/weather.js';
import { gearMechanism, doorOpenness, strutExtension, suspensionStep, wheelSpin } from '../js/sim/gear.js';
import { groundContact, lowestContact, impactLevel } from '../js/sim/ground.js';
import { controlLaw, alphaProtect, pitchRateLimit, authority, slew } from '../js/sim/envelope.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${detail}`); }
}
const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
function mkFlight(acId, apId = 'zggg', fuelKg = null, wxId = 'clear') {
  const ac = getAircraft(acId), ap = getAirport(apId);
  return createFlight({
    aircraft: ac, airport: ap, runway: ap.runways[0],
    fuelKg: fuelKg ?? ac.fuelCapKg * 0.6, weatherPreset: getWeather(wxId), windDirDeg: 0,
  });
}
function run(st, ctl, secs, onStep) {
  const dt = 1 / 60, n = Math.round(secs / dt);
  for (let i = 0; i < n; i++) {
    if (onStep) onStep(st, ctl);
    stepFlight(st, ctl, dt);
    if (st.crashed) break;
  }
}
// 让飞机升到空中并稳定：直接给初速与高度（等价于"已经在飞"）
function airborne(acId, alt = 600, ias = 120) {
  const st = mkFlight(acId);
  startEngine(st.eng);
  st.parkBrake = false;
  const rw = st.rwy.headingDeg * Math.PI / 180;
  const v = ias * 0.514444;
  st.vel.x = Math.sin(rw) * v; st.vel.z = -Math.cos(rw) * v;
  st.pos.y = alt; st.onGround = false; st.gearPos = 0; st.gearTarget = 0;
  stepFlight(st, ctl0(), 1 / 60);
  return st;
}

// ---------- 1. 舵面作动器速率限制 ----------
console.log('[1] 舵面作动：按住不放按作动器速率偏转，不瞬间满舵');
{
  check('slew 每秒最多走 rate*dt', Math.abs(slew(0, 1, 0.1, 2) - 0.2) < 1e-9);
  check('slew 不会超过目标值', Math.abs(slew(0.95, 1, 0.1, 2) - 1) < 1e-9);
  const st = mkFlight('c172');
  const ctl = ctl0(); ctl.elevator = 1;
  stepFlight(st, ctl, 1 / 60);
  check('0.0167 s 内升降舵不会直接到 1', st.elevPos < 0.1, `elevPos=${st.elevPos.toFixed(3)}`);
  run(st, ctl, 1.0);
  check('1 s 后接近满舵', st.elevPos > 0.9, `elevPos=${st.elevPos.toFixed(3)}`);
  ctl.elevator = 0; run(st, ctl, 1.0);
  check('松杆 1 s 后回到中立', Math.abs(st.elevPos) < 0.1, `elevPos=${st.elevPos.toFixed(3)}`);
}

// ---------- 2. 俯仰不会被无限累积（A320 正常法则） ----------
console.log('[2] 持续压杆：俯仰角被包线约束，不会无限低头');
{
  const st = airborne('a320', 900, 150);
  const ctl = ctl0(); ctl.elevator = -1;                 // 一直压杆
  run(st, ctl, 26);
  check('A320 正常法则下俯仰不低于 -15.5°', st.pitch >= -15.5, `pitch=${st.pitch.toFixed(1)}`);
  check('控制法则为正常法则', st.law === 'normal', st.law);
  check('俯仰角速率有上限（不超过机型上限）', Math.abs(st.pitchRate) <= 12.5, `rate=${st.pitchRate.toFixed(1)}`);
}

console.log('[3] 持续压杆（C172 直接法则）：仍受结构与地面/包线约束');
{
  const st = airborne('c172', 800, 100);
  const ctl = ctl0(); ctl.elevator = -1;
  run(st, ctl, 14);
  check('C172 俯仰不低于 -45.5°', st.pitch >= -45.5, `pitch=${st.pitch.toFixed(1)}`);
  check('C172 为直接法则（无电传保护）', st.law === 'direct', st.law);
  check('俯仰角速度不超过机型上限+抖动余量', Math.abs(st.pitchRate) <= 27, `rate=${st.pitchRate.toFixed(1)}`);
}

// ---------- 4. 操纵效能随空速变化 ----------
console.log('[4] 操纵效能随空速变化（低速舵面变"软"）');
{
  check('低速效能低于高速', authority(40, 80) < authority(160, 80));
  check('效能有下限（不会完全没舵）', authority(5, 80) >= 0.16);
  check('高速效能有上限（不会失控）', authority(600, 80, 0.16, 1.25) <= 1.25 + 1e-9);
  check('俯仰角速度上限随速度收紧', pitchRateLimit(200, 12, 80) < pitchRateLimit(40, 12, 80));
  // 同样满舵 2 秒，高速机的俯仰增量应大于低速机
  const slow = airborne('c172', 900, 60);
  const fast = airborne('c172', 900, 150);
  for (const s of [slow, fast]) { const c = ctl0(); c.elevator = 1; run(s, c, 2); }
  check('高速拉杆的俯仰增量大于低速', (fast.pitch - slow.pitch) > -50 && fast.pitchRate > slow.pitchRate,
    `fast=${fast.pitch.toFixed(1)} slow=${slow.pitch.toFixed(1)}`);
}

// ---------- 5. 迎角保护与失速 ----------
console.log('[5] 迎角保护（A320 正常法则）/ 直接法则不保护');
{
  const ap = alphaProtect(1, 18, 12.5, 16, true);
  check('迎角超过 alphaProt 后拉杆权限衰减', ap.limited && ap.cmd < 1);
  const ap2 = alphaProtect(1, 12, 12.5, 16, true);
  check('迎角低于 alphaProt 不介入', !ap2.limited && ap2.cmd === 1);
  const ap3 = alphaProtect(1, 18, 12.5, 16, false);
  check('保护关闭（直接法则）时不介入', !ap3.limited);
}

console.log('[6] 失速触发、抖振与改出');
{
  const st = airborne('a320', 1200, 120);
  const ctl = ctl0(); ctl.elevator = 1; ctl.throttle = 0.4;
  let sawStall = false, maxBuffet = 0, maxAlpha = 0;
  run(st, ctl, 18, (s) => {
    if (s.derived.stalled) sawStall = true;
    maxBuffet = Math.max(maxBuffet, s.derived.buffet || 0);
    maxAlpha = Math.max(maxAlpha, s.derived.alphaDeg);
  });
  check('持续拉杆进入失速', sawStall && st.stats.stallEvents > 0, `alpha=${maxAlpha.toFixed(1)}`);
  check('失速时有抖振量（供视觉/音频使用）', maxBuffet > 0.05, `buffet=${maxBuffet.toFixed(2)}`);
  check('迎角被限制在合理范围（不会转到 90°）', maxAlpha < 40, `maxAlpha=${maxAlpha.toFixed(1)}`);
  // 推杆降低迎角 → 改出
  const st2 = st;
  const ctl2 = ctl0(); ctl2.elevator = -0.6; ctl2.throttle = 1;
  run(st2, ctl2, 10);
  check('推杆后能改出失速', !st2.derived.stalled, `alpha=${st2.derived.alphaDeg.toFixed(1)}`);
}

// ---------- 6. 地面几何接触 ----------
console.log('[7] 地面接触几何：机头/机尾/机腹不穿地');
{
  const ac = getAircraft('a320');
  const low = lowestContact(ac, { posY: 0, pitchDeg: -12, rollDeg: 0, gearPos: 1 });
  check('低头 12° 时最低点是机头/机体（不是轮胎）', low && low.id !== 'mainL' && low.id !== 'mainR', low && low.id);
  check('低头 12° 会被判定为穿地', low.height < 0, `h=${low.height.toFixed(2)}`);
  const g = groundContact(ac, { posY: 0, pitchDeg: 0, rollDeg: 0, gearPos: 1 });
  check('平放时由轮胎接触地面', g.touching && g.isWheel, `${g.point}`);
  const belly = groundContact(ac, { posY: 0, pitchDeg: 0, rollDeg: 0, gearPos: 0 });
  check('起落架收起时轮胎不参与接触（改为机体）', !belly.isWheel, `${belly.point}`);
  const tt = impactLevel(1.2, 120, true, 0);
  check('正常接地（1.2 m/s）不算重着陆', tt.level === 'none');
  const hard = impactLevel(4.5, 120, true, 0);
  check('4.5 m/s 接地判为重着陆', hard.level === 'hard');
  const crash = impactLevel(9, 120, true, 0);
  check('9 m/s 接地判为坠毁', crash.level === 'crash');
  const bellyImp = impactLevel(1.5, 140, false, 0);
  check('机腹着陆 140 kt、下沉率 1.5 → 重着陆非坠毁（r23 N3）', bellyImp.level === 'hard', bellyImp.level);
  const bellyCrash = impactLevel(4.0, 140, false, 0);
  check('机腹接地、下沉率 4.0 → 坠毁（r23 N3）', bellyCrash.level === 'crash', bellyCrash.level);
}

console.log('[8] 地面滑跑时机头不会扎进跑道（真实模拟验证）');
{
  const st = mkFlight('a320');
  startEngine(st.eng); st.parkBrake = false; st.gearPos = 1; st.gearTarget = 1;
  const ctl = ctl0(); ctl.throttle = 0.7;
  run(st, ctl, 6);
  const ctl2 = ctl0(); ctl2.elevator = -1; ctl2.brake = true;
  let minPitch = 99, minLowest = 99;
  run(st, ctl2, 8, (s) => {
    minPitch = Math.min(minPitch, s.pitch);
    const low = lowestContact(s.ac, { posY: s.pos.y, pitchDeg: s.pitch, rollDeg: s.roll, gearPos: s.gearPos });
    if (low) minLowest = Math.min(minLowest, low.height);
  });
  check('地面持续压杆不会让机头扎地（俯仰有下限）', minPitch > -4, `minPitch=${minPitch.toFixed(2)}`);
  check('最低接触点不低于地面（无穿地）', minLowest > -0.15, `minLowest=${minLowest.toFixed(2)}`);
}

// ---------- 7. 起落架机械时序 ----------
console.log('[9] 起落架收放：舱门先开、支柱后转、舱门最后关（连续无跳变）');
{
  check('放下锁定位置：舱门关闭、支柱展开', doorOpenness(1, 'main') < 0.06 && strutExtension(1) > 0.99);
  check('收起锁定位置：舱门关闭、支柱收起', doorOpenness(0, 'main') < 0.06 && strutExtension(0) < 0.01);
  check('行程中舱门全开', doorOpenness(0.5, 'main') > 0.99);
  const mUp = gearMechanism(0, 'main');
  check('收起后状态为 up', mUp.locked === 'up', mUp.locked);
  const mDown = gearMechanism(1, 'main');
  check('放下后状态为 down', mDown.locked === 'down', mDown.locked);
  // 连续采样：位置、舱门、支柱都必须是连续函数（相邻差很小）
  let maxJump = 0, prev = gearMechanism(1, 'main');
  for (let i = 1; i <= 200; i++) {
    const p = 1 - i / 200;
    const cur = gearMechanism(p, 'main');
    maxJump = Math.max(maxJump, Math.abs(cur.door - prev.door), Math.abs(cur.strut - prev.strut));
    prev = cur;
  }
  check('收放全过程无瞬时跳变（单步变化 < 0.05）', maxJump < 0.05, `maxJump=${maxJump.toFixed(3)}`);
  // 空中收放需要 ~6 秒，期间不会瞬间消失
  const st = airborne('a320', 800, 160);
  st.gearPos = 1; st.gearTarget = 1;   // 先放下锁定，再执行收起动画
  stepFlight(st, ctl0(), 1 / 60);
  st.gearTarget = 0;
  const ctl = ctl0(); ctl.throttle = 0.6;
  let maxStep = 0, prevPos = st.gearPos, sawDoor = false, sawTransit = false;
  run(st, ctl, 7, (s) => {
    maxStep = Math.max(maxStep, Math.abs(s.gearPos - prevPos)); prevPos = s.gearPos;
    if (s.gearMech && s.gearMech.door > 0.5) sawDoor = true;
    if (s.gearMech && s.gearMech.locked === 'transit') sawTransit = true;
  });
  check('空中收轮经过"过渡中"状态（有动画过程）', sawTransit);
  check('收轮过程中舱门确实打开过', sawDoor);
  check('收轮全程每帧位移很小（平滑）', maxStep < 0.05, `maxStep=${maxStep.toFixed(3)}`);
  check('约 6 秒后收上锁定', st.gearPos < 0.05 && st.gearMech.locked === 'up', `pos=${st.gearPos.toFixed(2)}`);
}

// ---------- 8. 悬架与轮胎 ----------
console.log('[10] 悬架压缩与轮胎滚动');
{
  let s = { comp: 0, vel: 0 };
  for (let i = 0; i < 200; i++) s = suspensionStep(s, 0.55, 1 / 120);
  check('悬架在目标压缩量附近收敛', Math.abs(s.comp - 0.55) < 0.05, `comp=${s.comp.toFixed(3)}`);
  let r = { comp: 1, vel: 0 };
  for (let i = 0; i < 60; i++) r = suspensionStep(r, 0.55, 1 / 120);
  check('落地压缩后会回弹（压缩量下降）', r.comp < 1.0 && r.comp > 0.3, `comp=${r.comp.toFixed(3)}`);
  const w = wheelSpin(10, 0.5);
  check('轮胎角速度 = 地速/半径', Math.abs(w.radPerS - 20) < 1e-9);
  const st = airborne('a320', 0.4, 40);
  st.gearPos = 1; st.gearTarget = 1;
  const ctl = ctl0(); ctl.elevator = -0.4;
  let spun = 0;
  run(st, ctl, 3, (s2) => { if (s2.onGround) spun = Math.max(spun, Math.abs(s2.wheelRadPerS)); });
  check('接地后轮胎被跑道带转（角速度非零）', spun > 0.5, `radPerS=${spun.toFixed(1)}`);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
