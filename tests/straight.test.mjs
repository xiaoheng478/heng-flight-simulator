// HENG FLIGHT SIMULATOR — 直线飞行专项测试（任务书 21.5）
// 目的：证明「无输入、无风、已配平」的稳定巡航不会自己漂向一侧。
// 运行：node tests/straight.test.mjs
// 输出具体数据（初末航向/横滚/俯仰/输入/位置），不只是"通过"两个字。
import { createFlight, stepFlight } from '../js/sim/fdm.js';
import { startEngine } from '../js/sim/engine.js';
import { getAircraft } from '../js/data/aircraft.js';
import { getAirport } from '../js/data/airports.js';
import { getWeather } from '../js/sim/weather.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}${detail ? ' · ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ' · ' + detail : ''}`); }
}
const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
const R2D = 180 / Math.PI;

function setupCruise(acId, apId, assist, speedKt, altM, trimThr = 0.62) {
  const ac = getAircraft(acId), ap = getAirport(apId);
  const st = createFlight({
    aircraft: ac, airport: ap, runway: ap.runways[0],
    fuelKg: ac.fuelCapKg * 0.6, weatherPreset: getWeather('clear'), windDirDeg: 0, assist,
  });
  startEngine(st.eng);
  st.parkBrake = false; st.onGround = false;
  st.gearPos = 1; st.gearTarget = 1; st.flapPos = 0; st.flapTarget = 0;
  st.pos = { x: 0, y: altM, z: -70 };
  st.pitch = 1.5; st.roll = 0; st.heading = st.rwy.headingDeg;
  st.pitchRate = 0; st.rollRate = 0; st.yawRate = 0;
  const v = speedKt / 1.94384;                     // kt → m/s
  const psi = st.heading * Math.PI / 180;
  st.vel = { x: v * Math.sin(psi), y: 0, z: -v * Math.cos(psi) };
  st.trimThrottle = trimThr;
  return st;
}

function fly(st, secs, ctlFn) {
  const dt = 1 / 60, n = Math.round(secs / dt);
  const log = { samples: [], maxCtl: { elevator: 0, aileron: 0, rudder: 0 } };
  for (let i = 0; i < n; i++) {
    const ctl = ctlFn ? ctlFn(i * dt, st) : { ...ctl0(), throttle: st.trimThrottle || 0 };
    log.maxCtl.elevator = Math.max(log.maxCtl.elevator, Math.abs(ctl.elevator));
    log.maxCtl.aileron = Math.max(log.maxCtl.aileron, Math.abs(ctl.aileron));
    log.maxCtl.rudder = Math.max(log.maxCtl.rudder, Math.abs(ctl.rudder));
    stepFlight(st, ctl, dt);
    if (st.crashed) break;
    if (i % 600 === 0) log.samples.push({
      t: +(i * dt).toFixed(0), hdg: +st.heading.toFixed(2),
      roll: +st.roll.toFixed(2), pitch: +st.pitch.toFixed(2), alt: +st.pos.y.toFixed(0),
    });
  }
  log.samples.push({ t: secs, hdg: +st.heading.toFixed(2), roll: +st.roll.toFixed(2), pitch: +st.pitch.toFixed(2), alt: +st.pos.y.toFixed(0) });
  return log;
}

function scenario(title, acId, assist, speedKt) {
  console.log(`\n[${title}]`);
  const st = setupCruise(acId, 'zggg', assist, speedKt, 800, acId === 'b738' ? 0.68 : 0.62);
  const hdg0 = st.heading, roll0 = st.roll, pitch0 = st.pitch;
  const p0 = { ...st.pos };
  // 先让飞机自己配平 5 秒（模拟玩家松手后的状态），再测 60 秒
  fly(st, 5);
  const hdgA = st.heading, rollA = st.roll, pitchA = st.pitch;
  const log = fly(st, 60);
  const drift = ((st.heading - hdgA + 540) % 360) - 180;
  const rollEnd = st.roll, pitchEnd = st.pitch;
  const c = log.maxCtl;
  console.log('  采样：', log.samples.map(s => `t${s.t}s hdg${s.hdg} roll${s.roll} pitch${s.pitch} alt${s.alt}`).join(' | '));
  console.log(`  输入残量：elevator=${c.elevator.toFixed(3)} aileron=${c.aileron.toFixed(3)} rudder=${c.rudder.toFixed(3)}`);
  check('60 秒内无操纵输入（输入恒为 0）', c.elevator === 0 && c.aileron === 0 && c.rudder === 0);
  check('横滚不持续累积（末坡度 < 6°）', Math.abs(rollEnd) < 6, `roll=${rollEnd.toFixed(2)}°`);
  check('航向漂移 < 6°', Math.abs(drift) < 6, `drift=${drift.toFixed(2)}°`);
  check('高度保持（60 秒下沉 < 260 m，不触发接地）', st.pos.y > p0.y - 260 && !st.onGround, `alt=${st.pos.y.toFixed(0)}m`);
  check('未失速、未坠毁', !st.crashed && !st._stalled, `stalled=${st._stalled} crashed=${st.crashed}`);
  return { drift, rollEnd, pitchEnd, hdgA, hdg0, rollA, pitchA, pos: st.pos, p0 };
}

const res = [];
res.push(scenario('C172 无辅助（纯气动）', 'c172', 0, 105));
res.push(scenario('C172 标准辅助', 'c172', 1, 105));
res.push(scenario('B738 标准辅助', 'b738', 1, 250));

// 反向验证：给 2° 初始坡度，看是否收敛回平（有阻尼的稳定系统）
console.log('\n[附加] 2° 初始坡度是否收敛');
{
  const st = setupCruise('c172', 'zggg', 1, 105, 800);
  st.roll = 2; st.rollRate = 0;
  fly(st, 30);
  check('初始 2° 坡度 30 秒内回平（|roll| < 1°）', Math.abs(st.roll) < 1, `roll=${st.roll.toFixed(2)}°`);
  check('回平过程不振荡（|rollRate| 末值 < 2°/s）', Math.abs(st.rollRate) < 2, `rollRate=${st.rollRate.toFixed(2)}°/s`);
}

// 反向验证：方向舵压住 1 秒后松手，偏航不应继续累积
console.log('\n[附加] 方向舵 1 秒后松手');
{
  const st = setupCruise('c172', 'zggg', 1, 105, 800);
  fly(st, 3);
  const hdgA = st.heading;
  fly(st, 1, () => ({ ...ctl0(), rudder: 1 }));
  const hdgB = st.heading;
  fly(st, 20);
  const drift2 = ((st.heading - hdgB + 540) % 360) - 180;
  check('松舵后 20 秒航向增量 < 4°（偏航已阻尼）', Math.abs(drift2) < 4, `drift=${drift2.toFixed(2)}°`);
  check('松舵瞬间确有偏航响应（> 0.2°）', Math.abs(((hdgB - hdgA + 540) % 360) - 180) > 0.2, `rudderTurn=${(((hdgB - hdgA + 540) % 360) - 180).toFixed(2)}°`);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
if (fail) process.exitCode = 1;
