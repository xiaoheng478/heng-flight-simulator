// HENG FLIGHT SIMULATOR — V4.0 系统测试：航路/自动驾驶/载荷重心/多帧率稳定性/目的地
// 运行：node tests/v4-systems.test.mjs
import { createFlight, stepFlight, massKg } from '../js/sim/fdm.js';
import { startEngine } from '../js/sim/engine.js';
import { getAircraft } from '../js/data/aircraft.js';
import { getAirport, AIRPORTS } from '../js/data/airports.js';
import { getWeather } from '../js/sim/weather.js';
import { haversineKm, initialBearingDeg, buildPlan } from '../js/sim/route.js';
import { terrainHeightAt } from '../js/sim/terrain.js';
import { qualityParams } from '../js/settings.js';
import { createAutopilot, stepAutopilot } from '../js/sim/autopilot.js';
import { createDoor, requestDoor, DOOR_STATE } from '../js/sim/door.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${detail}`); }
}
const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
const DT = 1 / 60;
function mk(acId, apId, extra = {}) {
  const ac = getAircraft(acId), ap = getAirport(apId);
  return createFlight({ aircraft: ac, airport: ap, runway: ap.runways[0], fuelKg: ac.fuelCapKg * 0.5, weatherPreset: getWeather('clear'), windDirDeg: 0, ...extra });
}
function airborne(st, altM, spdKt) {
  st.onGround = false; st.pos.y = altM; st.pos.z = -2000;
  st.vel.z = -spdKt * 0.514444; st.vel.x = 0; st.vel.y = 0;
  startEngine(st.eng); st.parkBrake = false;
}

// ---------- 1. 机场数据库完整性 ----------
console.log('[1] 机场数据库');
{
  check('机场数量 ≥ 9', AIRPORTS.length >= 9, `${AIRPORTS.length}`);
  let ok = true;
  for (const a of AIRPORTS) {
    if (!(a.lat >= -90 && a.lat <= 90 && a.lon >= -180 && a.lon <= 180)) ok = false;
    if (!a.runways.length || a.runways.some(r => r.lengthM < 1500 || r.lengthM > 4500)) ok = false;
    if (!(a.elevM >= 0 && a.elevM < 100)) ok = false;
  }
  check('全部机场经纬度/跑道/标高合理', ok);
}

// ---------- 2. 航路计算 ----------
console.log('[2] 大圆航路与航班计划');
{
  const gz = getAirport('zggg'), hk = getAirport('vhhh');
  const dist = haversineKm(gz.lat, gz.lon, hk.lat, hk.lon);
  check('广州→香港大圆距离 ≈135 km', dist > 125 && dist < 145, `${dist.toFixed(1)} km`);
  const brg = initialBearingDeg(gz.lat, gz.lon, hk.lat, hk.lon);
  check('初始航向为东南向（140~165°）', brg > 140 && brg < 165, `${brg.toFixed(0)}°`);
  const ac = getAircraft('a320');
  const plan = buildPlan({ depAp: gz, depRwy: gz.runways[0], destAp: hk, destRwy: hk.runways[0], aircraft: ac, cruiseAltFt: 35000, fuelKg: 8000, pax: 150, cargoKg: 2000 });
  check('航路点 ≥ 3 个', plan.waypoints.length >= 3, `${plan.waypoints.length}`);
  const destDist = Math.hypot(plan.destLocal.x, plan.destLocal.z) / 1000;
  check('目的地本地坐标距离与大圆一致（±3%）', Math.abs(destDist - dist) / dist < 0.03, `${destDist.toFixed(1)} vs ${dist.toFixed(1)} km`);
  check('预计时间 25~45 分钟', plan.eteMin >= 25 && plan.eteMin <= 45, `${plan.eteMin} min`);
  check('燃油需求为正且小于满油', plan.fuelNeededKg > 1000 && plan.fuelNeededKg < ac.fuelCapKg, `${plan.fuelNeededKg} kg`);
  check('正常配载检查全过', !plan.checks.overMtow && !plan.checks.overMlw && !plan.checks.fuelShort && !plan.checks.cgOut,
    JSON.stringify(plan.checks));
  const planShort = buildPlan({ depAp: gz, depRwy: gz.runways[0], destAp: hk, destRwy: hk.runways[0], aircraft: ac, fuelKg: 500, pax: 150, cargoKg: 2000 });
  check('燃油不足被检出', planShort.checks.fuelShort === true);
  const c172 = getAircraft('c172');
  const planOver = buildPlan({ depAp: gz, depRwy: gz.runways[0], destAp: hk, destRwy: hk.runways[0], aircraft: c172, fuelKg: 144, pax: 3, cargoKg: 60 });
  check('C172 满载超重被检出', planOver.checks.overMtow === true, `tow=${planOver.checks.towKg}`);
  const planCg = buildPlan({ depAp: gz, depRwy: gz.runways[0], destAp: hk, destRwy: hk.runways[0], aircraft: c172, fuelKg: 50, pax: 0, cargoKg: 500 });
  check('极端后重心被检出', planCg.checks.cgOut === true, `cg=${planCg.checks.cgMac}`);
}

// ---------- 3. 载荷真实影响 ----------
console.log('[3] 载荷与重心进入物理');
{
  const ac = getAircraft('b738'), ap = getAirport('zggg');
  const light = createFlight({ aircraft: ac, airport: ap, runway: ap.runways[0], fuelKg: 5000, weatherPreset: getWeather('clear'), windDirDeg: 0, pax: 0, cargoKg: 0 });
  const heavy = createFlight({ aircraft: ac, airport: ap, runway: ap.runways[0], fuelKg: 5000, weatherPreset: getWeather('clear'), windDirDeg: 0, pax: 180, cargoKg: 3000 });
  check('满载比空载重 18,120 kg', Math.abs((massKg(heavy) - massKg(light)) - (180 * 84 + 3000)) < 1,
    `${(massKg(heavy) - massKg(light)).toFixed(0)}`);
  check('重心随后载增大而后移', heavy.cgMac > light.cgMac, `${light.cgMac} → ${heavy.cgMac}`);
}

// ---------- 4. 多帧率物理稳定性（阶段 B） ----------
console.log('[4] 物理与帧率无关 + 无持续抖动');
{
  // 同一场景分别用 30/60/120 fps 的步长推进 30 秒，结果应基本一致
  function runAt(fps) {
    const st = mk('a320', 'zggg');
    airborne(st, 2500, 230);
    const ctl = ctl0(); ctl.throttle = 0.52;
    const dt = 1 / fps;
    for (let i = 0; i < 30 * fps; i++) {
      ctl.elevator = Math.max(-1, Math.min(1, (2 - st.pitch) * 0.10));
      stepFlight(st, ctl, dt);
    }
    return st;
  }
  const r30 = runAt(30), r60 = runAt(60), r120 = runAt(120);
  check('30 vs 60 fps：30 秒后高度差 <25 m', Math.abs(r30.pos.y - r60.pos.y) < 25, `${r30.pos.y.toFixed(0)} vs ${r60.pos.y.toFixed(0)}`);
  check('60 vs 120 fps：30 秒后高度差 <25 m', Math.abs(r60.pos.y - r120.pos.y) < 25, `${r60.pos.y.toFixed(0)} vs ${r120.pos.y.toFixed(0)}`);
  check('30 vs 120 fps：速度差 <6 kt', Math.abs(r30.derived.iasKt - r120.derived.iasKt) < 6,
    `${r30.derived.iasKt.toFixed(0)} vs ${r120.derived.iasKt.toFixed(0)}`);

  // 地面静止：60 秒内不应有位置/姿态抖动累积
  const st = mk('b738', 'zggg');
  let maxDrift = 0, maxPitch = 0, compMin = 9, compMax = -9;
  for (let i = 0; i < 60 * 60; i++) {
    stepFlight(st, ctl0(), DT);
    maxDrift = Math.max(maxDrift, Math.hypot(st.pos.x, st.pos.z + 70));
    maxPitch = Math.max(maxPitch, Math.abs(st.pitch));
    compMin = Math.min(compMin, st.gearComp); compMax = Math.max(compMax, st.gearComp);
  }
  check('停机 60 秒位置漂移 <0.1 m', maxDrift < 0.1, `${maxDrift.toFixed(3)} m`);
  check('停机 60 秒俯仰抖动 <0.05°', maxPitch < 0.05, `${maxPitch.toFixed(3)}°`);
  check('停机悬架压缩稳定（波动 <0.05）', compMax - compMin < 0.05, `${compMin.toFixed(2)}~${compMax.toFixed(2)}`);

  // 空中长时稳定性：俯仰振荡不发散
  const st2 = mk('b738', 'zggg');
  airborne(st2, 3000, 250);
  const ctl2 = ctl0(); ctl2.throttle = 0.55;
  let varFirst = 0, varLast = 0, n1 = 0, n2 = 0, mean = 0;
  const samples = [];
  for (let i = 0; i < 120 * 60; i++) {
    ctl2.elevator = Math.max(-1, Math.min(1, (2 - st2.pitch) * 0.10));
    stepFlight(st2, ctl2, DT);
    if (i % 30 === 0) samples.push(st2.pitch);
  }
  const half = Math.floor(samples.length / 2);
  const sd = arr => { const m = arr.reduce((a, b) => a + b, 0) / arr.length; return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length); };
  varFirst = sd(samples.slice(0, half)); varLast = sd(samples.slice(half));
  check('巡航 120 秒俯仰振荡不发散', varLast < varFirst * 1.6 + 0.3, `sd ${varFirst.toFixed(2)} → ${varLast.toFixed(2)}`);
  check('巡航 120 秒未坠毁/无 NaN', !st2.crashed && Number.isFinite(st2.pitch) && Number.isFinite(st2.pos.y));
}

// ---------- 5. 自动驾驶 ----------
console.log('[5] 自动驾驶 HDG/ALT/SPD/LNAV');
{
  const st = mk('b738', 'zggg');
  airborne(st, 2000, 210);
  const ap = createAutopilot();
  ap.on = true; ap.hdg = true; ap.alt = true; ap.spd = true;
  ap.tgtHdgDeg = (st.heading + 40) % 360; ap.tgtAltM = 2600 + st.ap.elevM; ap.tgtSpdKt = 250;
  const ctl = ctl0();
  for (let i = 0; i < 150 * 60; i++) { stepAutopilot(ap, st, ctl, DT); stepFlight(st, ctl, DT); if (st.crashed) break; }
  const hdgErr = Math.abs(((ap.tgtHdgDeg - st.heading + 540) % 360) - 180);
  check('HDG 保持：150 秒后航向误差 <4°', hdgErr < 4, `err=${(180 - hdgErr).toFixed(1)}°`);
  check('ALT 保持：高度误差 <45 m', Math.abs((st.ap.elevM + st.pos.y) - ap.tgtAltM) < 45,
    `alt=${(st.ap.elevM + st.pos.y).toFixed(0)} tgt=${ap.tgtAltM}`);
  check('SPD 保持：速度误差 <9 kt', Math.abs(st.derived.iasKt - 250) < 9, `ias=${st.derived.iasKt.toFixed(0)}`);
  check('AP 飞行未坠毁', !st.crashed, st.crashReason);

  // LNAV：跟随航路点，剩余距离持续减小
  const gz = getAirport('zggg'), hk = getAirport('vhhh'), ac = getAircraft('a320');
  const plan = buildPlan({ depAp: gz, depRwy: gz.runways[0], destAp: hk, destRwy: hk.runways[0], aircraft: ac, fuelKg: 8000, pax: 150, cargoKg: 2000 });
  const st2 = createFlight({ aircraft: ac, airport: gz, runway: gz.runways[0], fuelKg: 8000, weatherPreset: getWeather('clear'), windDirDeg: 0, plan, pax: 150, cargoKg: 2000 });
  airborne(st2, 3000, 240);
  const ap2 = createAutopilot();
  ap2.on = true; ap2.lnav = true; ap2.alt = true; ap2.spd = true;
  ap2.tgtAltM = 3000 + gz.elevM; ap2.tgtSpdKt = 250;
  const ctl2 = ctl0();
  stepFlight(st2, ctl2, DT);
  const remain0 = st2.nav.distRemainKm;
  for (let i = 0; i < 300 * 60; i++) { stepAutopilot(ap2, st2, ctl2, DT); stepFlight(st2, ctl2, DT); if (st2.crashed) break; }
  check('LNAV：300 秒后剩余距离减少 >25 km', remain0 - st2.nav.distRemainKm > 25,
    `${remain0.toFixed(0)} → ${st2.nav.distRemainKm.toFixed(0)} km`);
  check('LNAV 飞行未坠毁', !st2.crashed, st2.crashReason);
}

// ---------- 6. 目的地地面与到达 ----------
console.log('[6] 目的地机场地面高度与到达判定');
{
  const gz = getAirport('zggg'), ba = getAirport('zbaa'), ac = getAircraft('b738');
  const plan = buildPlan({ depAp: gz, depRwy: gz.runways[0], destAp: ba, destRwy: ba.runways[0], aircraft: ac, fuelKg: 15000, pax: 100, cargoKg: 1000 });
  const st = createFlight({ aircraft: ac, airport: gz, runway: gz.runways[0], fuelKg: 15000, weatherPreset: getWeather('clear'), windDirDeg: 0, plan, pax: 100, cargoKg: 1000 });
  // 把飞机放到目的地机场上空 250 m（AGL 按目的地标高），对准其跑道方向下降接地
  st.pos.x = plan.destLocal.x; st.pos.z = plan.destLocal.z + 2500;
  st.pos.y = plan.destGroundRelM + 250;
  st.heading = ba.runways[0].headingDeg;
  st.onGround = false; st.vel.z = -70; st.vel.y = -2.2;
  startEngine(st.eng); st.parkBrake = false; st.flapTarget = 30;
  const ctl = ctl0(); ctl.throttle = 0.25;
  for (let i = 0; i < 90 * 60; i++) {
    ctl.elevator = Math.max(-1, Math.min(1, (1.5 - st.pitch) * 0.10));
    stepFlight(st, ctl, DT);
    if (st.onGround || st.crashed) break;
  }
  check('在目的地接地（未坠毁）', (st.onGround && !st.crashed), st.crashReason);
  check('接地高度 = 目的地标高差（±3 m）', Math.abs(st.pos.y - plan.destGroundRelM) < 3,
    `posY=${st.pos.y.toFixed(1)} rel=${plan.destGroundRelM}`);
  check('到达被判定', st.stats.arrived === true);
  check('高度表读数 = 目的地机场标高（±10 ft）', Math.abs(st.derived.altFt - ba.elevM * 3.28084) < 10,
    `alt=${st.derived.altFt.toFixed(0)} ft`);
}

// ---------- 7. r19：停机时 ETA 按巡航速度估算（旧逻辑用 15 m/s 下限除，VHHH→RJTT 显示 3387 分钟）----------
console.log('[7] 停机 ETA');
{
  const vh = getAirport('vhhh'), rj = getAirport('rjtt'), ac = getAircraft('a320');
  const plan = buildPlan({ depAp: vh, depRwy: vh.runways[0], destAp: rj, destRwy: rj.runways[0], aircraft: ac, cruiseAltFt: 39000, fuelKg: 15000, pax: 120, cargoKg: 1500 });
  const st = createFlight({ aircraft: ac, airport: vh, runway: vh.runways[0], fuelKg: 15000, weatherPreset: getWeather('cloudy'), windDirDeg: 0, plan, pax: 120, cargoKg: 1500 });
  const ctl = ctl0();
  for (let i = 0; i < 60; i++) stepFlight(st, ctl, DT);
  check('停机 ETA 接近计划 ETE（非几千分钟）', st.nav && st.nav.etaMin > 60 && st.nav.etaMin < 400,
    `etaMin=${st.nav?.etaMin} eteMin=${plan.eteMin}`);
  // 巡航速度下 ETA 改用真实地速：把速度提到约 400 kt，ETA 应与按地速算的一致（±15%）
  st.vel.z = -205; st.vel.x = 0;
  for (let i = 0; i < 60; i++) stepFlight(st, ctl, DT);
  const expectMin = (st.nav.distRemainKm * 1000) / (st.derived.gsKt * 0.514444) / 60;
  check('巡航 ETA 用真实地速', st.nav && Math.abs(st.nav.etaMin - expectMin) / expectMin < 0.15,
    `etaMin=${st.nav?.etaMin} expect=${expectMin.toFixed(0)} gsKt=${st.derived.gsKt.toFixed(0)}`);
}

// ---------- 8. r22：客舱门移动检查与发动机警告（M5） ----------
console.log('[8] 客舱门（r22 M5）');
{
  const d1 = createDoor();
  const moving = { onGround: true, derived: { gsKt: 10, engineRunning: false } };  // parkBrake 未定义
  const r1 = requestDoor(d1, true, moving);
  check('parkBrake 未定义且飞机在移动时禁止开门', r1.ok === false && d1.target === 0, r1.msg);
  const d2 = createDoor();
  const parkedEng = { onGround: true, parkBrake: true, derived: { gsKt: 0, engineRunning: true } };
  const r2 = requestDoor(d2, true, parkedEng);
  check('发动机运转时开门放行但给警告', r2.ok === true && r2.msg.includes('发动机运转中') && d2.state === DOOR_STATE.OPENING, r2.msg);
  const d3 = createDoor();
  const parkedOff = { onGround: true, parkBrake: true, derived: { gsKt: 0, engineRunning: false } };
  const r3 = requestDoor(d3, true, parkedOff);
  check('发动机关闭时开门为普通提示', r3.ok === true && !r3.msg.includes('发动机运转中'), r3.msg);
}

// ---------- 9. 画质参数（r23 N4） ----------
console.log('[9] 画质参数（r23 N4）');
{
  check('低画质 far = 16000（覆盖地形山体约 14.5 km，不再闪现）', qualityParams('low').far === 16000, `${qualityParams('low').far}`);
  let threw = false;
  try { qualityParams('high'); qualityParams('medium'); qualityParams('low'); } catch { threw = true; }
  check('无 DOM 环境（Node）调用 qualityParams 不抛错', !threw);
}

// ---------- 10. r24：目的地标高过渡（F3）/ derived.nav 本帧数据（L3） ----------
console.log('[10] r24 目的地标高与导航时序（F3/L3）');
{
  const la = getAirport('klax'), rj = getAirport('rjtt'), ac = getAircraft('a320');
  const plan = buildPlan({ depAp: la, depRwy: la.runways[0], destAp: rj, destRwy: rj.runways[0], aircraft: ac, fuelKg: 12000, pax: 100, cargoKg: 1000 });
  check('F3：KLAX(38 m)→RJTT(6 m) 标高差 = −32 m', plan.destGroundRelM === -32, `${plan.destGroundRelM}`);
  // 飞机停在目的地地面上：旧实现 Math.max 吞掉负标高差、−6 硬地板还会
  // 把 pos.y 弹到 −6；新实现 terrainH 应为 −32、agl≈0、pos.y 保持 −32
  const st = createFlight({ aircraft: ac, airport: la, runway: la.runways[0], fuelKg: 12000, weatherPreset: getWeather('clear'), windDirDeg: 0, plan, pax: 100, cargoKg: 1000 });
  st.pos.x = plan.destLocal.x; st.pos.z = plan.destLocal.z; st.pos.y = plan.destGroundRelM;
  for (let i = 0; i < 30; i++) stepFlight(st, ctl0(), DT);
  check('F3：目的地地面 terrainH ≈ −32（负标高差生效）', Math.abs(st.terrainH - (-32)) < 0.5, `terrainH=${st.terrainH.toFixed(2)}`);
  check('F3：目的地地面 agl ≈ 0、仍在地面、未坠毁', Math.abs(st.agl) < 0.5 && st.onGround && !st.crashed,
    `agl=${st.agl.toFixed(2)} onGround=${st.onGround} crashed=${st.crashed}`);
  check('F3：pos.y 保持 ≈ −32（无 −6 硬地板弹起）', Math.abs(st.pos.y - (-32)) < 1, `posY=${st.pos.y.toFixed(2)}`);
  // 过渡带中点（距目的地 7500 m，k=0.5）：terrainH 应为原始地形与标高差各半
  const st2 = createFlight({ aircraft: ac, airport: la, runway: la.runways[0], fuelKg: 12000, weatherPreset: getWeather('clear'), windDirDeg: 0, plan, pax: 100, cargoKg: 1000 });
  st2.pos.x = plan.destLocal.x + 7500; st2.pos.z = plan.destLocal.z; st2.pos.y = 500; st2.onGround = false;
  stepFlight(st2, ctl0(), DT);
  const th = -la.runways[0].headingDeg * Math.PI / 180;
  const wx2 = st2.pos.x * Math.cos(th) + st2.pos.z * Math.sin(th);
  const wz2 = st2.pos.z * Math.cos(th) - st2.pos.x * Math.sin(th);
  const rawT = terrainHeightAt(wx2, wz2);
  check('F3：7500 m 处 terrainH 为一半混合（线性过渡）',
    Math.abs(st2.terrainH - (rawT * 0.5 + (-32) * 0.5)) < 0.6, `terrainH=${st2.terrainH.toFixed(2)} raw=${rawT.toFixed(2)}`);

  // L3：stepFlight 先 updateNav 再 updateDerived，首帧 derived.nav 即有数据
  // （旧顺序首帧 derived.nav 为 null，第二帧才填充）
  const st3 = mk('a320', 'zggg', { plan, pax: 100, cargoKg: 1000 });
  stepFlight(st3, ctl0(), DT);
  check('L3：首帧 derived.nav 已填充（本帧导航数据）', !!st3.derived.nav && st3.derived.nav === st3.nav,
    `derived.nav=${st3.derived.nav && st3.derived.nav.nextName}`);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
