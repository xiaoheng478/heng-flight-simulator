// HENG FLIGHT SIMULATOR — 第二阶段单测：飞行阶段状态机 + 起飞/着陆性能估算
// 运行：node tests/phase.test.mjs
import assert from 'node:assert/strict';
import { nextPhase, updatePhase, PHASE_LABELS } from '../js/sim/phase.js';
import { stallSpeedKt, clMaxAt, vrKtAtWeight, takeoffRollM, landingRollM, runwayCheck } from '../js/sim/perf.js';
import { AIRCRAFT } from '../js/data/aircraft.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log(`  PASS ${name}`); }
  catch (e) { fail++; console.log(`  FAIL ${name} · ${e.message}`); }
}
const approx = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} ±${tol}`);

const C172 = AIRCRAFT.find(a => a.id === 'c172');
const A320 = AIRCRAFT.find(a => a.id === 'a320');
const B738 = AIRCRAFT.find(a => a.id === 'b738');

console.log('\n[1] 飞行阶段：地面段');
t('停机 → 滑行（地速 8 kt）', () => {
  assert.equal(nextPhase({ onGround: true, gsKt: 8, wasAirborne: false, phase: 'parked' }), 'taxi');
});
t('滑行 → 起飞滑跑（地速 40 kt）', () => {
  assert.equal(nextPhase({ onGround: true, gsKt: 40, wasAirborne: false, phase: 'taxi' }), 'takeoff');
});
t('离地后不再被判成滑行/停机', () => {
  const p = nextPhase({ onGround: false, gsKt: 60, vsFpm: 400, altAglM: 30, wasAirborne: true, phase: 'takeoff' });
  assert.equal(p, 'liftoff');
});
t('接地滑跑 → 停稳', () => {
  assert.equal(nextPhase({ onGround: true, gsKt: 18, wasAirborne: true, phase: 'touchdown' }), 'rollout');
  assert.equal(nextPhase({ onGround: true, gsKt: 0, wasAirborne: true, phase: 'rollout' }), 'stopped');
});

console.log('\n[2] 飞行阶段：空中段');
t('刚离地低空爬升 = 离地爬升', () => {
  assert.equal(nextPhase({ onGround: false, gsKt: 90, vsFpm: 1200, altAglM: 40, wasAirborne: true, phase: 'takeoff' }), 'liftoff');
});
t('离过地后低空平飞不再倒回「离地爬升」', () => {
  assert.equal(nextPhase({ onGround: false, gsKt: 90, vsFpm: 400, altAglM: 60, wasAirborne: true, phase: 'climb', climbedAboveM: 900 }), 'climb');
});
t('高空正升降率 = 爬升', () => {
  assert.equal(nextPhase({ onGround: false, gsKt: 150, vsFpm: 900, altAglM: 2500, wasAirborne: true, phase: 'liftoff' }), 'climb');
});
t('高空近零升降率 = 巡航', () => {
  assert.equal(nextPhase({ onGround: false, gsKt: 130, vsFpm: 20, altAglM: 3000, wasAirborne: true, phase: 'climb' }), 'cruise');
});
t('下降 → 进近 → 拉平（高度递减）', () => {
  assert.equal(nextPhase({ onGround: false, vsFpm: -800, altAglM: 1500, wasAirborne: true, climbedAboveM: 1500 }), 'descent');
  assert.equal(nextPhase({ onGround: false, vsFpm: -700, altAglM: 250, wasAirborne: true, climbedAboveM: 1500 }), 'approach');
  assert.equal(nextPhase({ onGround: false, vsFpm: -600, altAglM: 40, wasAirborne: true, climbedAboveM: 1500 }), 'approach');
  assert.equal(nextPhase({ onGround: false, vsFpm: -400, altAglM: 10, wasAirborne: true, climbedAboveM: 1500 }), 'flare');
});
t('刚离地低高度不会被判成拉平/进近', () => {
  assert.equal(nextPhase({ onGround: false, vsFpm: -80, altAglM: 6, wasAirborne: true, phase: 'liftoff', climbedAboveM: 12 }), 'liftoff');
});
t('进近阶段不因升降率抖动来回闪', () => {
  assert.equal(nextPhase({ onGround: false, vsFpm: -40, altAglM: 200, wasAirborne: true, phase: 'approach', climbedAboveM: 900 }), 'approach');
  assert.equal(nextPhase({ onGround: false, vsFpm: 150, altAglM: 200, wasAirborne: true, phase: 'approach', climbedAboveM: 900 }), 'approach');
});
t('复飞（明显爬升）会离开进近阶段', () => {
  assert.equal(nextPhase({ onGround: false, vsFpm: 900, altAglM: 200, wasAirborne: true, phase: 'approach', climbedAboveM: 900 }), 'climb');
});
t('坠毁优先级最高', () => {
  assert.equal(nextPhase({ onGround: false, vsFpm: 0, altAglM: 100, crashed: true }), 'crash');
});
t('所有阶段都有中文标签', () => {
  for (const k of ['parked', 'taxi', 'takeoff', 'liftoff', 'climb', 'cruise', 'descent',
    'approach', 'flare', 'touchdown', 'rollout', 'stopped', 'crash']) {
    assert.ok(PHASE_LABELS[k] && PHASE_LABELS[k].length > 0, `缺标签 ${k}`);
  }
});

console.log('\n[3] 气动：升力系数与失速速度');
t('襟翼增加最大升力系数', () => {
  const clean = clMaxAt(C172, 0), full = clMaxAt(C172, 1);
  assert.ok(full > clean, '全襟翼 CLmax 应更大');
  approx(full, C172.clMaxFlaps, 0.001, '全襟翼等于数据表值');
});
t('失速速度随重量增加（√W 关系）', () => {
  const args = { rho: 1.225, S: C172.wingAreaM2, clMax: C172.clMax };
  const light = stallSpeedKt({ ...args, weightKg: 900 });
  const heavy = stallSpeedKt({ ...args, weightKg: 1157 });
  approx(heavy / light, Math.sqrt(1157 / 900), 0.02, '重量比');
});
t('失速速度与数据表量级一致（C172 干净、MTOW）', () => {
  const v = stallSpeedKt({ weightKg: C172.mtowKg, rho: 1.225, S: C172.wingAreaM2, clMax: C172.clMax });
  approx(v, C172.stallCleanKt, 8, 'C172 Vs 量级');
});
t('全襟翼失速速度更低', () => {
  const a = { rho: 1.225, S: A320.wingAreaM2, weightKg: A320.mtowKg };
  const clean = stallSpeedKt({ ...a, clMax: clMaxAt(A320, 0) });
  const flaps = stallSpeedKt({ ...a, clMax: clMaxAt(A320, 1) });
  assert.ok(flaps < clean, `襟翼失速应更低：${flaps} vs ${clean}`);
});
t('高空密度低 → 表速失速不变（表速是密度补偿量）', () => {
  const sea = stallSpeedKt({ weightKg: 78000, rho: 1.225, S: A320.wingAreaM2, clMax: 1.93 });
  const high = stallSpeedKt({ weightKg: 78000, rho: 0.6, S: A320.wingAreaM2, clMax: 1.93 });
  approx(high, sea, 0.5, '表速不随高度变化');
});

console.log('\n[4] 性能估算');
t('VR 随重量修正，且限制在 ±15%', () => {
  approx(vrKtAtWeight(A320, A320.mtowKg), A320.vrKt, 0.5, 'MTOW 时等于参考值');
  assert.ok(vrKtAtWeight(A320, A320.mtowKg * 0.6) < A320.vrKt, '轻载 VR 更低');
  assert.ok(vrKtAtWeight(A320, 1) >= A320.vrKt * 0.84, '下限钳位');
});
t('起飞滑跑：逆风更短、顺风更长、高高原更长', () => {
  const base = { ac: A320, weightKg: A320.mtowKg, rho: 1.225, vrKt: A320.vrKt };
  const base0 = takeoffRollM({ ...base, headwindMs: 0 });
  const head = takeoffRollM({ ...base, headwindMs: 8 });
  const tail = takeoffRollM({ ...base, headwindMs: -8 });
  const high = takeoffRollM({ ...base, rho: 0.95 });
  assert.ok(head < base0 && tail > base0, `风影响：head ${head} base ${base0} tail ${tail}`);
  assert.ok(high > base0, '空气稀薄应更长');
  approx(base0, A320.takeoffRollM, 10, '无风基准等于手册参考值');
});
t('着陆滑跑：接地速度快/顺风更长', () => {
  const base = landingRollM({ ac: A320, touchdownKt: A320.vrefKt });
  const fast = landingRollM({ ac: A320, touchdownKt: A320.vrefKt * 1.3 });
  const tail = landingRollM({ ac: A320, touchdownKt: A320.vrefKt, tailwindMs: 6 });
  assert.ok(fast > base && tail > base, `fast ${fast} base ${base} tail ${tail}`);
});
t('跑道余量判定三档', () => {
  const ok = runwayCheck({ needM: 1000, availableM: 3000 });
  const tight = runwayCheck({ needM: 2000, availableM: 2500 });
  const bad = runwayCheck({ needM: 3000, availableM: 2600 });
  assert.ok(ok.ok && !ok.tight, '充足');
  assert.ok(tight.ok && tight.tight, '偏紧');
  assert.ok(!bad.ok, '不足');
});
t('B738 起飞滑跑估算与手册量级一致（±25%）', () => {
  const d = takeoffRollM({ ac: B738, weightKg: B738.mtowKg, rho: 1.225, vrKt: B738.vrKt });
  approx(d, B738.takeoffRollM, B738.takeoffRollM * 0.25, '手册量级');
});
t('逆风缩短着陆滑跑距离（M9）', () => {
  const calm = landingRollM({ ac: A320, touchdownKt: A320.vrefKt, tailwindMs: 0 });
  const head = landingRollM({ ac: A320, touchdownKt: A320.vrefKt, tailwindMs: -6 });
  assert.ok(head < calm, `逆风 ${head} 应小于无风 ${calm}`);
  approx(head / calm, 0.85, 0.001, '逆风 6 m/s 时风项触及 0.85 下限');
});

console.log('\n[6] updatePhase：起飞滑跑口径（H3）与接地时间线（M8）');
function mkGroundSt() {
  return {
    onGround: true, crashed: false, phase: 'parked', phaseTime: 0, phaseMaxAlt: 0, _tdHold: 0,
    agl: 0, pos: { x: 0, y: 0, z: 0 }, parkBrake: false,
    _eo: { out01: 0.3 },
    stats: { totalTime: 0, wasAirborne: false, phaseTimes: {}, phaseLog: [] },
  };
}
t('小油门滑行不计入起飞滑跑距离（H3）', () => {
  const st = mkGroundSt();
  const d = { gsKt: 12, vsFpm: 0 };
  for (let i = 0; i < 600; i++) updatePhase(st, 1 / 60, d);   // 滑行 10 s（约 62 m）
  assert.ok(!st.stats.rollStarted, '滑行不应置位起滑');
  assert.ok(!st.stats.takeoffRollDistanceM, `滑行段不应计入，实际 ${st.stats.takeoffRollDistanceM}`);
});
t('起飞推力置位后只累计起滑段（H3）', () => {
  const st = mkGroundSt();
  const d = { gsKt: 12, vsFpm: 0 };
  for (let i = 0; i < 600; i++) updatePhase(st, 1 / 60, d);   // 先滑行 10 s
  st._eo = { out01: 1 };                                       // 推满起飞推力
  d.gsKt = 60;
  for (let i = 0; i < 600; i++) updatePhase(st, 1 / 60, d);   // 起滑 10 s（约 309 m）
  assert.ok(st.stats.rollStarted, '起飞推力应置位起滑');
  approx(st.stats.takeoffRollDistanceM, 60 * 0.514444 * 10, 1, '只累计起滑段（不含滑行 62 m）');
});
t('驻车刹车未松开时不起滑置位（H3）', () => {
  const st = mkGroundSt();
  st.parkBrake = true; st._eo = { out01: 1 };
  const d = { gsKt: 0, vsFpm: 0 };
  for (let i = 0; i < 120; i++) updatePhase(st, 1 / 60, d);
  assert.ok(!st.stats.rollStarted && !st.stats.takeoffRollDistanceM);
});
t('接地保持期内 phaseLog 补记 touchdown 且只记一条（M8）', () => {
  const st = mkGroundSt();
  st.phase = 'flare';
  st.stats.phaseLog.push({ t: 0, phase: 'flare', label: '拉平' });
  st.stats.wasAirborne = true;
  st._tdHold = 2.0;
  const d = { gsKt: 40, vsFpm: 0 };
  for (let i = 0; i < 4; i++) updatePhase(st, 0.5, d);        // 2 秒保持期
  const td = st.stats.phaseLog.filter(e => e.phase === 'touchdown');
  assert.equal(td.length, 1, `touchdown 应恰有 1 条，实际 ${td.length}`);
  assert.equal(st.phase, 'touchdown');
});

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
