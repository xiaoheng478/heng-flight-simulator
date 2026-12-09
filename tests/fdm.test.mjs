// HENG FLIGHT SIMULATOR — 飞行动力学自动化测试
// 运行：node tests/fdm.test.mjs（或 npm test）
// 包含：分项物理测试 + 脚本自动驾驶完整飞行（起飞→爬升→转弯→下降→着陆→刹车停稳）
import { createFlight, stepFlight } from '../js/sim/fdm.js';
import { startEngine } from '../js/sim/engine.js';
import { getAircraft } from '../js/data/aircraft.js';
import { getAirport } from '../js/data/airports.js';
import { getWeather } from '../js/sim/weather.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${detail}`); }
}
const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
function mkFlight(acId, apId, rwyIdx = 0, fuelKg = null, wxId = 'clear', windDir = 0) {
  const ac = getAircraft(acId), ap = getAirport(apId);
  return createFlight({
    aircraft: ac, airport: ap, runway: ap.runways[rwyIdx],
    fuelKg: fuelKg ?? ac.fuelCapKg * 0.6,
    weatherPreset: getWeather(wxId), windDirDeg: windDir,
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
const wrapDeg = d => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };

// ---------- 1. 地面加速 ----------
console.log('[1] 发动机启动 + 油门 → 地面加速');
{
  const st = mkFlight('c172', 'zggg');
  const ctl = ctl0();
  check('发动机未启动时无推力滑行', (() => { run(st, ctl, 3); return st.derived.gsKt < 0.5; })());
  startEngine(st.eng); st.parkBrake = false; ctl.throttle = 1;
  run(st, ctl, 8);
  check('全油门 8 秒后地速 > 20 kt', st.derived.gsKt > 20, `gs=${st.derived.gsKt.toFixed(1)}`);
  check('位移 > 50 m', Math.hypot(st.pos.x, st.pos.z) > 50);
}
// ---------- 2. 驻车刹车 ----------
console.log('[2] 驻车刹车保持静止');
{
  const st = mkFlight('c172', 'zggg');
  const ctl = ctl0(); startEngine(st.eng); ctl.throttle = 1; // parkBrake 默认 true
  run(st, ctl, 5);
  check('全油门+驻车刹车 5 秒仍静止', st.derived.gsKt < 1, `gs=${st.derived.gsKt.toFixed(2)}`);
}
// ---------- 3. 起落架/襟翼作动 ----------
console.log('[3] 起落架收放与襟翼行程');
{
  // WOW 地面安全锁：地面强制收轮应被拒绝
  const g = mkFlight('b738', 'klax');
  g.gearTarget = 0;
  run(g, ctl0(), 6);
  check('地面 WOW 锁：禁止收起落架', g.gearPos > 0.9 && g.gearTarget === 1, `gearPos=${g.gearPos.toFixed(2)} target=${g.gearTarget}`);
  // 离地后才允许收放
  const st = mkFlight('b738', 'klax');
  st.onGround = false; st.pos.y = 300;
  st.gearTarget = 0; st.flapTarget = 30;
  run(st, ctl0(), 8);
  check('离地后起落架 8 秒内收起', st.gearPos < 0.05, `gearPos=${st.gearPos.toFixed(2)}`);
  check('襟翼到达 30°', Math.abs(st.flapPos - 30) < 1, `flap=${st.flapPos.toFixed(1)}`);
}
// ---------- 4. 燃油消耗与耗尽停车 ----------
console.log('[4] 燃油系统');
{
  const st = mkFlight('c172', 'zggg', 0, 20);
  const ctl = ctl0(); startEngine(st.eng); ctl.throttle = 1; st.parkBrake = true;
  const f0 = st.eng.fuelKg;
  run(st, ctl, 60);
  check('全油门 60 秒燃油减少', st.eng.fuelKg < f0 - 0.3, `${f0}→${st.eng.fuelKg.toFixed(2)}`);
  const st2 = mkFlight('c172', 'zggg', 0, 0.4);
  const ctl2 = ctl0(); startEngine(st2.eng); ctl2.throttle = 1;
  run(st2, ctl2, 300);
  check('燃油耗尽后发动机停车', st2.eng.flameout === true && st2.derived.engineRunning === false);
}
// ---------- 5. 完整自动飞行（C172） ----------
console.log('[5] 自动驾驶完整飞行：起飞→爬升→180°转弯→下降→着陆→停稳');
function autoFly(acId, apId, opts = {}) {
  const st = mkFlight(acId, apId, 0, null, opts.wx || 'clear', opts.windDir || 0);
  const ac = st.ac;
  const ctl = ctl0();
  startEngine(st.eng); st.parkBrake = false;
  // 襟翼目标必须用本机型的合法档位：A320 是 CONF 档位序号（1=CONF1），不是角度
  const FLAP_TO = ac.id === 'a320' ? 1 : ac.id === 'c172' ? 10 : 15;
  const FLAP_MID = ac.id === 'a320' ? 2 : ac.id === 'c172' ? 20 : 15;
  const FLAP_FULL = ac.id === 'a320' ? 4 : 30;
  st.flapTarget = FLAP_TO;
  const startHdg = st.heading;
  let phase = 'roll', turned = false, liftoffDist = 0, result = {};
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 600; i++) {
    const d = st.derived, agl = st.pos.y;
    if (phase === 'roll') {
      ctl.throttle = 1;
      ctl.rudder = Math.max(-1, Math.min(1, wrapDeg(startHdg - st.heading) * 0.06));
      if (!st.onGround) { phase = 'climb'; liftoffDist = Math.hypot(st.pos.x, st.pos.z); }
      else if (d.iasKt >= ac.rotateKt) ctl.elevator = Math.max(-1, Math.min(1, (12 - st.pitch) * 0.12));
      else ctl.elevator = 0;
    } else if (phase === 'climb') {
      ctl.throttle = Math.max(0.55, Math.min(1, 1.15 - Math.max(0, agl - 150) / 300));
      if (ac.gearFixed === false && agl > 15) st.gearTarget = 0;
      if (d.iasKt > 90) st.flapTarget = 0;
      const tp = Math.max(-6, Math.min(12, (300 - agl) * 0.04));
      ctl.elevator = Math.max(-1, Math.min(1, (tp - st.pitch) * 0.12));
      if (agl > 240) phase = 'turn';
    } else if (phase === 'turn') {
      ctl.throttle = ac.engineKind === 'jet' ? 0.6 : 0.85;
      const target = (startHdg + 180) % 360;
      const err = wrapDeg(target - st.heading);
      const tr = Math.abs(err) > 12 ? 25 : 0;
      ctl.aileron = Math.max(-1, Math.min(1, (tr - st.roll) * 0.5));
      ctl.elevator = Math.max(-1, Math.min(1, (2 - st.pitch) * 0.12));
      if (Math.abs(err) <= 12) { turned = true; phase = 'descend'; }
    } else if (phase === 'descend') {
      ctl.aileron = Math.max(-1, Math.min(1, (0 - st.roll) * 0.06));
      const vref = ac.vrefKt;
      if (d.iasKt > vref * 1.45) {
        // 先减速：收油门、保持高度，用襟翼/起落架增阻（喷气机能量管理）
        ctl.throttle = ac.engineKind === 'jet' ? 0 : 0.1;
        if (d.iasKt < 250) st.flapTarget = FLAP_MID;
        if (d.iasKt < vref * 1.55 && ac.gearFixed === false) st.gearTarget = 1;
        const tp = Math.max(-2, Math.min(6, (250 - agl) * 0.03));
        ctl.elevator = Math.max(-1, Math.min(1, (tp - st.pitch) * 0.12));
      } else {
        // 进近：带功率下降，低空拉平并收油门让飞机坐下去（否则地面效应浮着不落）
        if (ac.gearFixed === false) st.gearTarget = 1;
        st.flapTarget = FLAP_FULL;
        ctl.throttle = agl > 25 ? (ac.engineKind === 'jet' ? 0.34 : 0.18) : (ac.engineKind === 'jet' ? 0.05 : 0.03);
        const tp = agl > 25 ? Math.max(-7, Math.min(2, -agl * 0.02)) : 4.5;
        ctl.elevator = Math.max(-1, Math.min(1, (tp - st.pitch) * 0.12));
      }
      if (st.onGround) phase = 'rollout';
    } else if (phase === 'rollout') {
      ctl.throttle = 0; ctl.brake = true; ctl.elevator = 0;
      if (d.gsKt < 0.5) { result.done = true; break; }
    }
    stepFlight(st, ctl, dt);
    if (st.crashed) break;
  }
  result.st = st; result.turned = turned; result.liftoffDist = liftoffDist;
  return result;
}
{
  const r = autoFly('c172', 'zggg');
  const st = r.st;
  check('未坠毁', !st.crashed, st.crashReason);
  check('成功离地', st.stats.wasAirborne);
  check('起飞滑跑距离 < 700 m', r.liftoffDist > 0 && r.liftoffDist < 700, `${r.liftoffDist.toFixed(0)} m`);
  check('最大高度 > 240 m AGL', st.stats.maxAltMsl - st.ap.elevM > 240, `${(st.stats.maxAltMsl - st.ap.elevM).toFixed(0)} m`);
  check('完成 180° 转弯', r.turned);
  check('完成着陆接地', !!st.stats.touchdown);
  check('接地下降率 < 3.5 m/s', st.stats.touchdown && st.stats.touchdown.sinkMs < 3.5, st.stats.touchdown ? `${st.stats.touchdown.sinkMs.toFixed(2)} m/s` : '无接地记录');
  check('刹车停稳', r.done === true, `gs=${st.derived.gsKt.toFixed(2)}`);
  check('飞行距离 > 1500 m', st.stats.distanceM > 1500, `${st.stats.distanceM.toFixed(0)} m`);
}
// ---------- 6. 喷气机起飞（KLAX） ----------
console.log('[6] B737-800 起飞性能');
{
  const r = autoFly('b738', 'klax');
  const st = r.st;
  check('喷气机成功离地', st.stats.wasAirborne && !st.crashed, st.crashReason);
  check('起飞滑跑 < 3000 m（跑道 3135 m 内）', r.liftoffDist > 0 && r.liftoffDist < 3000, `${r.liftoffDist.toFixed(0)} m`);
  check('喷气机完成完整飞行并停稳', r.done === true && !!st.stats.touchdown, `td sink=${st.stats.touchdown ? st.stats.touchdown.sinkMs.toFixed(2) : '无'}`);
}
// ---------- 7. 失速表现 ----------
console.log('[7] 失速：低速大迎角应出现失速');
{
  const st = mkFlight('c172', 'vhhh');
  const ctl = ctl0(); startEngine(st.eng); st.parkBrake = false; ctl.throttle = 1;
  // 先飞起来
  run(st, ctl, 40, (s, c) => {
    if (!s.onGround) { c.elevator = Math.max(-1, Math.min(1, (10 - s.pitch) * 0.12)); }
    else if (s.derived.iasKt >= 55) c.elevator = Math.max(-1, Math.min(1, (12 - s.pitch) * 0.12));
  });
  check('失速测试前已离地', st.stats.wasAirborne);
  ctl.throttle = 0;
  let sawStall = false;
  run(st, ctl, 30, (s, c) => {
    c.elevator = Math.max(-1, Math.min(1, (16 - s.pitch) * 0.12)); // 持续带杆保持大俯仰
    if (s.derived.stalled) sawStall = true;
  });
  check('出现失速状态', sawStall || st.stats.stallEvents > 0, `stallEvents=${st.stats.stallEvents}`);
  check('失速伴随高度损失/下降', st.derived.vsMs < 0.5, `vs=${st.derived.vsMs.toFixed(1)}`);
}
// ---------- 8. 侧风漂移 ----------
console.log('[8] 风对地速轨迹的影响');
{
  function drift(windDir) {
    const st = mkFlight('c172', 'zggg', 0, null, 'overcast', windDir);
    const ctl = ctl0(); startEngine(st.eng); st.parkBrake = false; ctl.throttle = 1;
    run(st, ctl, 45, (s, c) => {
      if (!s.onGround) c.elevator = Math.max(-1, Math.min(1, (8 - s.pitch) * 0.12));
      else if (s.derived.iasKt >= 55) c.elevator = Math.max(-1, Math.min(1, (12 - s.pitch) * 0.12));
    });
    return st.pos.x;
  }
  const calm = drift(360);      // 北风（顺跑道方向分量为主）
  const cross = drift(270);     // 西风：应把飞机向东 (+x) 吹
  check('西风使地面轨迹向东漂移', cross > calm + 30, `cross=${cross.toFixed(0)} calm=${calm.toFixed(0)}`);
}


// ---------- 9. A320 机型：独立参数与起飞性能 ----------
console.log('[9] Airbus A320-200 起飞性能');
{
  const r = autoFly('a320', 'klax');
  const st = r.st;
  check('A320 成功离地且未坠毁', st.stats.wasAirborne && !st.crashed, st.crashReason);
  check('A320 起飞滑跑 < 3200 m', r.liftoffDist > 0 && r.liftoffDist < 3200, `${r.liftoffDist.toFixed(0)} m`);
  check('A320 完成完整飞行并停稳', r.done === true && !!st.stats.touchdown,
    st.stats.touchdown ? `td sink=${st.stats.touchdown.sinkMs.toFixed(2)}` : '无接地');
  const ac = getAircraft('a320');
  check('A320 参数独立于 B738（MTOW/推力/翼面积不同）',
    ac.mtowKg !== getAircraft('b738').mtowKg && ac.maxThrustN !== getAircraft('b738').maxThrustN &&
    ac.wingAreaM2 !== getAircraft('b738').wingAreaM2, `${ac.mtowKg}/${ac.maxThrustN}/${ac.wingAreaM2}`);
  check('A320 襟翼为 CONF 档位（非角度）', ac.flapMode === 'conf' && ac.flapSteps.length === 5);
}

// ---------- 10. 过载与迎角告警 ----------
console.log('[10] 过载（法向加速度）与迎角告警');
{
  const st = mkFlight('c172', 'zggg', 0, 20);
  const ctl = ctl0(); startEngine(st.eng); st.parkBrake = false; ctl.throttle = 1;
  run(st, ctl, 12);                       // 加速到抬轮速度
  let maxNz = 0;
  run(st, ctl, 6, (s, c) => {
    c.elevator = 1;                        // 猛拉杆 → 大过载
    if (s.derived.loadFactor > maxNz) maxNz = s.derived.loadFactor;
  });
  check('拉升时机身产生 > 1.5 g 的法向过载', maxNz > 1.5, `max nz=${maxNz.toFixed(2)}`);
  check('记录到最大过载', st.stats.maxLoadFactor > 1.5, `${st.stats.maxLoadFactor.toFixed(2)} g`);
  const st2 = mkFlight('c172', 'zggg');
  const ctl2 = ctl0(); startEngine(st2.eng); st2.parkBrake = false; ctl2.throttle = 0.35;
  let sawHigh = false, sawStall = false;
  run(st2, ctl2, 40, (s, c) => {
    if (s.pitch < 26) c.elevator = 0.85;   // 低速大迎角
    if (s.derived.alphaHigh) sawHigh = true;
    if (s.derived.stalled) sawStall = true;
  });
  check('低速大迎角时出现「迎角偏大」告警', sawHigh, `alpha=${st2.derived.alphaDeg.toFixed(1)}`);
  check('继续拉杆最终进入失速', sawStall && st2.stats.stallEvents > 0, `stallEvents=${st2.stats.stallEvents}`);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
