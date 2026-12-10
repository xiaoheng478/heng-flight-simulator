// HENG FLIGHT SIMULATOR — VNAV 测试：下降剖面模块（GPT 生成、双重验证）+
// route 集成（st.vnav）+ 自动驾驶 VNAV 导引优先级
// 运行：node tests/vnav.test.mjs
import { calculateVNAV } from '../js/sim/vnav.js';
import { buildPlan, updateNav, localToWorld } from '../js/sim/route.js';
import { createAutopilot, stepAutopilot } from '../js/sim/autopilot.js';
import { createFlight } from '../js/sim/fdm.js';
import { getAircraft } from '../js/data/aircraft.js';
import { getAirport } from '../js/data/airports.js';
import { getWeather } from '../js/sim/weather.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${detail}`); }
}

// GPT 自测同款基准航线（VHHH→RJTT 示例距离 1590 NM、FL370、GS 450、3°）
function basePlan(wp03Min, wp03Max) {
  return {
    cruiseAltitudeFt: 37000,
    targetAltitudeFt: 3000,
    distanceToDestinationNm: 1590,
    groundSpeedKt: 450,
    descentAngleDeg: 3,
    maxDescentRateFpm: 3000,
    minDescentRateFpm: 500,
    waypoints: [
      { name: 'WP01', distanceToDestinationNm: 180, altitudeConstraint: { minAltitudeFt: 35000, maxAltitudeFt: 38000 } },
      { name: 'WP02', distanceToDestinationNm: 120, altitudeConstraint: { minAltitudeFt: 35000, maxAltitudeFt: 38000 } },
      { name: 'WP03', distanceToDestinationNm: 90, altitudeConstraint: { minAltitudeFt: wp03Min, maxAltitudeFt: wp03Max } },
      { name: 'WP04', distanceToDestinationNm: 40, altitudeConstraint: { minAltitudeFt: 14000, maxAltitudeFt: 17000 } },
      { name: 'WP05', distanceToDestinationNm: 12, altitudeConstraint: { minAltitudeFt: 5000, maxAltitudeFt: 8000 } },
    ],
  };
}

// ---------- 1. 基准场景（WP03 约束已修正为 30000–33000） ----------
console.log('[1] VNAV 基准场景');
{
  const r = calculateVNAV(basePlan(30000, 33000));
  const p = r.descentProfile;
  check('TOD ≈ 106.77 NM', Math.abs(p.todDistanceBeforeDestinationNm - 106.77) < 0.1, `${p.todDistanceBeforeDestinationNm}`);
  check('所需下降率 = 2388 fpm', p.requiredDescentRateFpm === 2388, `${p.requiredDescentRateFpm}`);
  check('指令垂直速度 = -2388 fpm', p.commandedVerticalSpeedFpm === -2388, `${p.commandedVerticalSpeedFpm}`);
  const wp03 = r.waypointConstraints.results.find(w => w.name === 'WP03');
  check('WP03 预测高度 = 31659 ft', wp03.predictedAltitudeFt === 31659, `${wp03.predictedAltitudeFt}`);
  check('航路点约束 5/5 通过', r.waypointConstraints.passed === 5 && r.waypointConstraints.failed === 0,
    `${r.waypointConstraints.passed}/${r.waypointConstraints.total}`);
  check('下降率在限制内', r.feasibility.descentRateWithinLimit === true);
  check('远离目的地时阶段为 CRUISE', p.flightPhase === 'CRUISE', p.flightPhase);
  const r2 = calculateVNAV({ ...basePlan(30000, 33000), distanceToDestinationNm: 50, waypoints: [] });
  check('越过 TOD 后阶段为 DESCENT', r2.descentProfile.flightPhase === 'DESCENT', r2.descentProfile.flightPhase);
  // 模块 feasibility.overall 含「尚未越过 TOD」项，过 TOD 后恒 false——
  // route.js 的 active 判定不直接用 overall，这里把该语义钉住防回归
  check('过 TOD 后 feasibility.overall 为 false（语义钉住）', r2.feasibility.overall === false);
}

// ---------- 2. 错误约束能被检出（原版 WP03 35000–37000） ----------
console.log('[2] 约束检出');
{
  const r = calculateVNAV(basePlan(35000, 37000));
  check('原版 WP03 约束下 1 个航路点失败', r.waypointConstraints.failed === 1, `${r.waypointConstraints.failed}`);
  const wp03 = r.waypointConstraints.results.find(w => w.name === 'WP03');
  check('失败点正是 WP03 且状态 FAIL', wp03.status === 'FAIL', wp03.status);
  check('给出约束违反警告', r.warnings.some(w => w.code === 'WAYPOINT_CONSTRAINT_VIOLATION'));
}

// ---------- 3. 输入验证与下降率限制 ----------
console.log('[3] 输入验证');
{
  let threw = 0;
  try { calculateVNAV({ cruiseAltitudeFt: 3000, targetAltitudeFt: 3000, distanceToDestinationNm: 100, groundSpeedKt: 450 }); } catch { threw++; }
  try { calculateVNAV({ cruiseAltitudeFt: 37000, targetAltitudeFt: 3000, distanceToDestinationNm: 100, groundSpeedKt: 20 }); } catch { threw++; }
  check('巡航≤目标、地速过低均抛错', threw === 2, `${threw}`);
  const r = calculateVNAV({ cruiseAltitudeFt: 37000, targetAltitudeFt: 3000, distanceToDestinationNm: 1590, groundSpeedKt: 600, maxDescentRateFpm: 3000 });
  check('GS 600 时所需下降率超限被标记', r.feasibility.descentRateWithinLimit === false &&
    r.warnings.some(w => w.code === 'DESCENT_RATE_LIMIT'));
}

// ---------- 4. route 集成：updateNav 写入 st.vnav ----------
console.log('[4] route 集成');
{
  const ac = getAircraft('a320');
  const hk = getAirport('vhhh'), tk = getAirport('rjtt');
  const plan = buildPlan({ depAp: hk, depRwy: hk.runways[0], destAp: tk, destRwy: tk.runways[0], aircraft: ac, cruiseAltFt: 37000, fuelKg: 12000, pax: 150, cargoKg: 2000 });
  check('VHHH→RJTT 计划距离 2800–3000 km', plan.distanceKm > 2800 && plan.distanceKm < 3000, `${plan.distanceKm}`);
  const st = createFlight({ aircraft: ac, airport: hk, runway: hk.runways[0], fuelKg: 12000, weatherPreset: getWeather('clear'), windDirDeg: 0 });
  st.plan = plan;
  st.derived.gsKt = 450;
  updateNav(st);
  check('出发点 st.vnav 已生成', !!st.vnav);
  check('TOD ≈ 106.77 NM（巡航 37000）', st.vnav && Math.abs(st.vnav.todDistNm - 106.77) < 0.5, `${st.vnav?.todDistNm}`);
  check('出发点阶段 CRUISE 且导引未激活', st.vnav && st.vnav.phase === 'CRUISE' && st.vnav.active === false);
  // 模拟已逐点飞过沿途航路点（updateNav 的切换逻辑是逐点推进的），
  // 再把位置放到距目的地约 3% 全程处
  st._wptIdx = plan.waypoints.length - 1;
  st.pos.x = plan.destLocal.x * 0.97;
  st.pos.z = plan.destLocal.z * 0.97;
  updateNav(st);
  check('接近目的地阶段 DESCENT 且导引激活', st.vnav && st.vnav.phase === 'DESCENT' && st.vnav.active === true,
    st.vnav ? `${st.vnav.phase}/${st.vnav.active}` : 'no vnav');
  check('导引指令 VS = -2388 fpm', st.vnav && st.vnav.cmdVsFpm === -2388, `${st.vnav?.cmdVsFpm}`);
}

// ---------- 5. 自动驾驶 VNAV 导引 ----------
console.log('[5] AP VNAV 导引');
{
  const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
  const mkSt = (altFt, vnav) => ({
    crashed: false, onGround: false, heading: 0, roll: 0, rollRate: 0, pitch: 0,
    pos: { x: 0, y: altFt / 3.28084 - 15, z: -1000 },
    ap: { elevM: 15 }, rwy: null, nav: null, vnav,
    derived: { iasKt: 450, vsMs: 0, gsKt: 450 },
  });
  const vn = { active: true, cmdVsFpm: -2388, targetAltFt: 3000 };
  // ALT 保持巡航高度 + VNAV 激活 → 应给出压低头下降指令
  const ap1 = createAutopilot(); ap1.on = true; ap1.alt = true; ap1.tgtAltM = 37000 / 3.28084;
  const ctl1 = ctl0(); stepAutopilot(ap1, mkSt(37000, vn), ctl1, 1 / 60);
  check('VNAV 激活时 AP 给出下降俯仰指令', ctl1.elevator < -0.3, `${ctl1.elevator}`);
  check('ap._vnavEngaged 置位', ap1._vnavEngaged === true);
  // VNAV 未激活 + ALT 保持当前高度 → 无俯仰指令
  const ap2 = createAutopilot(); ap2.on = true; ap2.alt = true; ap2.tgtAltM = 37000 / 3.28084;
  const ctl2 = ctl0(); stepAutopilot(ap2, mkSt(37000, { ...vn, active: false }), ctl2, 1 / 60);
  check('VNAV 未激活时 ALT 保持无俯仰指令', Math.abs(ctl2.elevator) < 0.01 && ap2._vnavEngaged === false, `${ctl2.elevator}`);
  // 飞行员显式 VS=0 优先于 VNAV
  const ap3 = createAutopilot(); ap3.on = true; ap3.vs = true; ap3.tgtVsFpm = 0;
  const ctl3 = ctl0(); stepAutopilot(ap3, mkSt(37000, vn), ctl3, 1 / 60);
  check('显式 VS 优先于 VNAV', Math.abs(ctl3.elevator) < 0.01 && ap3._vnavEngaged === false, `${ctl3.elevator}`);
  // 到达目标进近高度附近交还：3100 ft 时不再压低头
  const ap4 = createAutopilot(); ap4.on = true; ap4.alt = true; ap4.tgtAltM = 3100 / 3.28084;
  const ctl4 = ctl0(); stepAutopilot(ap4, mkSt(3100, vn), ctl4, 1 / 60);
  check('目标高度附近 VNAV 交还', ap4._vnavEngaged === false && Math.abs(ctl4.elevator) < 0.05, `${ctl4.elevator}`);
}

// ---------- 6. 自动驾驶下滑道高度基准（r24 H4 回退：场面相对高度 pos.y 口径） ----------
// r22 曾把 G/S 误差基准改为 st.agl（地形相对），Claude 贴文轮自我更正、
// 主代理裁定回退：下滑道定义相对跑道标高面，误差必须与 st.pos.y 同口径。
// 用 agl 时，进近航路下方的地形起伏会直接污染误差。
console.log('[6] AP G/S 高度基准（r24 回退 pos.y）');
{
  const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
  const GS_TAN_T = Math.tan(3 * Math.PI / 180);
  // 场景 A：距入口 5000 m，飞机恰在正确下滑道上（pos.y = 5000×tan3°），
  // 但航路下方有 200 m 高地形（agl = pos.y − 200）。pos.y 口径下误差 = 0，
  // AP 不得指令爬升，且输出必须与无地形（agl = pos.y）时完全一致；
  // 旧 agl 口径会误判低了 200 m 而指令爬升。
  const pathRate = 50 * 0.5144 * GS_TAN_T;         // 50 kt 地速沿 3° 下滑道的下降率
  const mkGsA = (agl) => ({
    crashed: false, onGround: false, heading: 0, roll: 0, rollRate: 0, pitch: 4 * pathRate,
    pos: { x: 0, y: 5000 * GS_TAN_T, z: -5000 }, agl,
    ap: { elevM: 15 }, rwy: { headingDeg: 0 }, nav: null, vnav: null,
    derived: { iasKt: 50, vsMs: -pathRate, gsKt: 50 },
  });
  const apA = createAutopilot(); apA.on = true; apA.gs = true;
  const ctlA = ctl0(); stepAutopilot(apA, mkGsA(5000 * GS_TAN_T - 200), ctlA, 1 / 60);
  check('H4 回退：在正确下滑道上（下方地形 200 m）不指令爬升', Math.abs(ctlA.elevator) < 0.02, `elevator=${ctlA.elevator}`);
  check('H4 回退：pos.y 口径下判定截获', apA.gsCaptured === true);
  const apA0 = createAutopilot(); apA0.on = true; apA0.gs = true;
  const ctlA0 = ctl0(); stepAutopilot(apA0, mkGsA(5000 * GS_TAN_T), ctlA0, 1 / 60);
  check('H4 回退：G/S 输出与地形无关（agl 变化不改变指令）', Math.abs(ctlA.elevator - ctlA0.elevator) < 1e-9,
    `${ctlA.elevator} vs ${ctlA0.elevator}`);
  // 场景 B（r22 旧测试场景的重新解读）：相对标高面高出下滑道 150 m
  //（pos.y=307.3、下滑道 157.2），哪怕 agl 恰为 157.3，也应判高而压低头、
  // 不判截获——下滑道相对的是跑道标高面，不是脚下地形。
  const mkGsB = () => ({
    crashed: false, onGround: false, heading: 0, roll: 0, rollRate: 0, pitch: 0,
    pos: { x: 0, y: 307.3, z: -3000 }, agl: 157.3,
    ap: { elevM: 15 }, rwy: { headingDeg: 0 }, nav: null, vnav: null,
    derived: { iasKt: 140, vsMs: 0, gsKt: 140 },
  });
  const apB = createAutopilot(); apB.on = true; apB.gs = true;
  const ctlB = ctl0(); stepAutopilot(apB, mkGsB(), ctlB, 1 / 60);
  check('H4 回退：高出下滑道 150 m（场面口径）→ 压低头修正', ctlB.elevator < -0.3, `elevator=${ctlB.elevator}`);
  check('H4 回退：误差 150 m 不判截获', apB.gsCaptured === false);
}

// ---------- 7. route r23 修复：N1 真方位 / N8 巡航默认 / N18 越过切换 ----------
console.log('[7] route r23（N1/N8/N18）');
{
  const ac = getAircraft('a320');
  const hk = getAirport('vhhh'), rj = getAirport('rjtt');
  // N1：RJTT 34L 跑道航向 337°。飞机位于下一航路点本地系正后方 10 km
  // （本地方位恰为 0°），brgToNext 必须是真方位 337，而非本地 0
  const plan = buildPlan({ depAp: rj, depRwy: rj.runways[0], destAp: hk, destRwy: hk.runways[0], aircraft: ac, cruiseAltFt: 37000, fuelKg: 12000, pax: 150, cargoKg: 2000 });
  check('plan.hdg 存入出发跑道航向（337）', plan.hdg === 337, `${plan.hdg}`);
  // 飞机沿航段方向退到航路点后方 10 km：本地方位 = 航段方向的本地方位，
  // 真方位应为本地方位 + 337（旧代码直接输出本地方位，差一个跑道航向）
  const w0 = plan.waypoints[0], w1 = plan.waypoints[1];
  const leg1Len = Math.hypot(w1.local.x - w0.local.x, w1.local.z - w0.local.z);
  const u1x = (w1.local.x - w0.local.x) / leg1Len, u1z = (w1.local.z - w0.local.z) / leg1Len;
  const st = { plan, pos: { x: w1.local.x - u1x * 10000, z: w1.local.z - u1z * 10000 }, derived: { gsKt: 450 }, ac, _wptIdx: 1 };
  updateNav(st);
  const brgLocalExp = (Math.atan2(u1x, -u1z) / (Math.PI / 180) + 360) % 360;
  const brgTrueExp = Math.round((brgLocalExp + 337) % 360);
  check('brgToNext = 本地方位 + 跑道航向（真方位）', st.nav.brgToNext === brgTrueExp, `${st.nav.brgToNext} vs ${brgTrueExp}`);
  const dW = localToWorld(w1.local.x - st.pos.x, w1.local.z - st.pos.z, plan.hdg);
  const expect = Math.round((Math.atan2(dW.x, -dW.z) / (Math.PI / 180) + 360) % 360);
  check('brgToNext 与 localToWorld 手算真方位一致', st.nav.brgToNext === expect, `${st.nav.brgToNext} vs ${expect}`);
  check('10 km 外未越过时不切换航路点', st._wptIdx === 1, `${st._wptIdx}`);

  // N18：侧偏 9 km 飞越航路点（距点约 10.3 km > 8 km 半径）必须靠
  // 「已越过」判定切换；同样侧偏但尚未飞到时不切换
  const plan2 = buildPlan({ depAp: hk, depRwy: hk.runways[0], destAp: rj, destRwy: rj.runways[0], aircraft: ac, cruiseAltFt: 37000, fuelKg: 12000, pax: 150, cargoKg: 2000 });
  const a = plan2.waypoints[0], b = plan2.waypoints[1];
  const legLen = Math.hypot(b.local.x - a.local.x, b.local.z - a.local.z);
  const ux = (b.local.x - a.local.x) / legLen, uz = (b.local.z - a.local.z) / legLen;
  const px = -uz, pz = ux;
  const mkSt = (along) => ({
    plan: plan2, ac, derived: { gsKt: 450 }, _wptIdx: 1,
    pos: { x: b.local.x + ux * along + px * 9000, z: b.local.z + uz * along + pz * 9000 },
  });
  const stPast = mkSt(5000);
  updateNav(stPast);
  check('侧偏 9 km 已飞越 → 航路点索引前进', stPast._wptIdx === 2, `idx=${stPast._wptIdx}`);
  const stBefore = mkSt(-5000);
  updateNav(stBefore);
  check('侧偏 9 km 未飞到 → 航路点索引不变', stBefore._wptIdx === 1, `idx=${stBefore._wptIdx}`);

  // N8：未传 cruiseAltFt 时按机型 planCruiseFt 取默认
  const c172 = getAircraft('c172');
  const planC = buildPlan({ depAp: hk, depRwy: hk.runways[0], destAp: rj, destRwy: rj.runways[0], aircraft: c172, fuelKg: 100, pax: 2, cargoKg: 20 });
  check('C172 未传巡航高度 → 9000 ft（planCruiseFt）', planC.cruiseAltFt === 9000, `${planC.cruiseAltFt}`);
  const planJ = buildPlan({ depAp: hk, depRwy: hk.runways[0], destAp: rj, destRwy: rj.runways[0], aircraft: ac, fuelKg: 12000, pax: 150, cargoKg: 2000 });
  check('A320 未传巡航高度 → 35000 ft（planCruiseFt）', planJ.cruiseAltFt === 35000, `${planJ.cruiseAltFt}`);
}

// ---------- 8. r24 自动驾驶修复：A1 VNAV 交还 / A2 失速断开 / A3 油门门槛 / A7 远离出发场 ----------
console.log('[8] AP r24（A1/A2/A3/A7）');
{
  const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
  const mkSt = (altFt, extra = {}) => ({
    crashed: false, onGround: false, heading: 0, roll: 0, rollRate: 0, pitch: 0,
    pos: { x: 0, y: altFt / 3.28084 - 15, z: -1000 },
    ap: { elevM: 15 }, rwy: null, nav: null, vnav: null,
    derived: { iasKt: 450, vsMs: 0, gsKt: 450 },
    ...extra,
  });
  const vn = { active: true, cmdVsFpm: -2388, targetAltFt: 3000 };

  // A1：VNAV 导引中下降到目标高度带 → 交还时 ALT 目标改设为当前高度，
  // 否则 ALT 会把飞机爬回 VNAV 接管前的旧巡航目标
  const ap1 = createAutopilot(); ap1.on = true; ap1.alt = true; ap1.tgtAltM = 37000 / 3.28084;
  stepAutopilot(ap1, mkSt(37000, { vnav: vn }), ctl0(), 1 / 60);
  check('A1：VNAV 导引中 _vnavEngaged 置位、未交还', ap1._vnavEngaged === true && ap1.vnavReleased === false);
  const stLow = mkSt(3100, { vnav: vn });
  const ctl1 = ctl0(); stepAutopilot(ap1, stLow, ctl1, 1 / 60);
  check('A1：到目标高度带交还（vnavReleased 置位）', ap1._vnavEngaged === false && ap1.vnavReleased === true);
  check('A1：交还后 ALT 目标 = 当前 MSL 高度（不爬回旧巡航目标）',
    Math.abs(ap1.tgtAltM - (stLow.ap.elevM + stLow.pos.y)) < 0.5,
    `tgtAltM=${ap1.tgtAltM.toFixed(1)} cur=${(stLow.ap.elevM + stLow.pos.y).toFixed(1)}`);
  check('A1：交还后 ALT 保持当前高度（无俯仰指令）', Math.abs(ctl1.elevator) < 0.05, `${ctl1.elevator}`);
  const ap1b = createAutopilot(); ap1b.on = true; ap1b.alt = true; ap1b.tgtAltM = 37000 / 3.28084;
  stepAutopilot(ap1b, mkSt(3100, { vnav: vn }), ctl0(), 1 / 60);
  check('A1：从未接管过 VNAV 时不改 ALT 目标、不置旗标',
    ap1b.vnavReleased === false && Math.abs(ap1b.tgtAltM - 37000 / 3.28084) < 0.01);

  // A2：失速时 AP 立即断开并记录原因，断开那一步不写操纵量
  const ap2 = createAutopilot(); ap2.on = true; ap2.alt = true; ap2.spd = true;
  const ctl2 = ctl0();
  stepAutopilot(ap2, mkSt(5000, { derived: { iasKt: 60, vsMs: -2, gsKt: 60, stalled: true } }), ctl2, 1 / 60);
  check('A2：失速时 AP 断开', ap2.on === false && ap2.alt === false && ap2.spd === false);
  check('A2：断开原因 = STALL', ap2.disconnectReason === 'STALL', `${ap2.disconnectReason}`);
  check('A2：断开那一步不写操纵量', ctl2.elevator === 0 && ctl2.aileron === 0 && ctl2.throttle === 0);

  // A3：APP/G-S 油门下限 0.25 只在离地 60 m 以上生效，低空不覆写飞行员油门
  const mkApp = (agl) => ({
    crashed: false, onGround: false, heading: 0, roll: 0, rollRate: 0, pitch: 0,
    pos: { x: 0, y: 157.2, z: -3000 }, agl,
    ap: { elevM: 15 }, rwy: { headingDeg: 0 }, nav: null, vnav: null, plan: null,
    derived: { iasKt: 140, vsMs: -3.7, gsKt: 140 },
  });
  const ap3a = createAutopilot(); ap3a.on = true; ap3a.app = true;
  const ctl3a = { ...ctl0(), throttle: 0.1 }; stepAutopilot(ap3a, mkApp(30), ctl3a, 1 / 60);
  check('A3：低空（AGL 30 m）不覆写飞行员油门', ctl3a.throttle === 0.1, `${ctl3a.throttle}`);
  const ap3b = createAutopilot(); ap3b.on = true; ap3b.app = true;
  const ctl3b = { ...ctl0(), throttle: 0.1 }; stepAutopilot(ap3b, mkApp(100), ctl3b, 1 / 60);
  check('A3：AGL 100 m 时油门下限 0.25 生效', ctl3b.throttle === 0.25, `${ctl3b.throttle}`);

  // A7：有飞行计划且远离出发场（本地系 >20 km）时 LOC/G-S 不写目标
  const mkFar = (z) => ({
    crashed: false, onGround: false, heading: 0, roll: 0, rollRate: 0, pitch: 0,
    pos: { x: 300, y: 157.2, z }, agl: 157.2,
    ap: { elevM: 15 }, rwy: { headingDeg: 0 }, nav: null, vnav: null, plan: {},
    derived: { iasKt: 140, vsMs: -3.7, gsKt: 140 },
  });
  const ap7a = createAutopilot(); ap7a.on = true; ap7a.app = true;
  const ctl7a = ctl0(); stepAutopilot(ap7a, mkFar(-25000), ctl7a, 1 / 60);
  check('A7：距出发场 25 km 时 LOC/G-S 不写操纵量', ctl7a.aileron === 0 && ctl7a.elevator === 0,
    `ail=${ctl7a.aileron} elev=${ctl7a.elevator}`);
  const ap7b = createAutopilot(); ap7b.on = true; ap7b.app = true;
  const ctl7b = ctl0(); stepAutopilot(ap7b, mkFar(-5000), ctl7b, 1 / 60);
  check('A7：距出发场 5 km 时 LOC 正常修正（对照）', ctl7b.aileron !== 0, `ail=${ctl7b.aileron}`);
}

console.log(`\nVNAV 测试：${pass} 通过 / ${fail} 失败`);
if (fail) process.exit(1);
