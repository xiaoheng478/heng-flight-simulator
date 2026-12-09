// HENG FLIGHT SIMULATOR — V3.0 强制验收测试
// 运行：node tests/v3-acceptance.test.mjs
// 按 V3.0 任务书第八节逐项执行：启动→滑跑（轮胎）→离地→爬升→收起落架（完整
// 动画）→襟翼（档位/警告）→下降→着陆（接地/减震）→滑跑（制动/方向）→停机，
// 外加俯仰包线、地形碰撞、高度表/AGL 同步、单位一致性。
// 全部断言来自真实模拟结果，不为通过而关闭任何警告或物理计算。
import { createFlight, stepFlight } from '../js/sim/fdm.js';
import { startEngine, stopEngine } from '../js/sim/engine.js';
import { getAircraft } from '../js/data/aircraft.js';
import { getAirport } from '../js/data/airports.js';
import { getWeather } from '../js/sim/weather.js';
import { terrainHeightAt, HILLS } from '../js/sim/terrain.js';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${detail}`); }
}
const ctl0 = () => ({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false });
function mkFlight(acId, apId, rwyIdx = 0) {
  const ac = getAircraft(acId), ap = getAirport(apId);
  return createFlight({
    aircraft: ac, airport: ap, runway: ap.runways[rwyIdx],
    fuelKg: ac.fuelCapKg * 0.6, weatherPreset: getWeather('clear'), windDirDeg: 0,
  });
}
const DT = 1 / 60;
function run(st, ctl, secs, onStep) {
  const n = Math.round(secs / DT);
  for (let i = 0; i < n; i++) {
    if (onStep) onStep(st, ctl);
    stepFlight(st, ctl, DT);
    if (st.crashed) break;
  }
}

// ---------- 1. 发动机启动 ----------
console.log('[1] 发动机启动与运转');
{
  const st = mkFlight('b738', 'zggg');
  const ctl = ctl0(); ctl.throttle = 1;
  run(st, ctl, 3);
  check('未启动：全油门 3 秒飞机不动', st.derived.gsKt < 0.5, `gs=${st.derived.gsKt.toFixed(2)}`);
  check('未启动：N1 为 0', (st.derived.n1 || 0) < 1, `n1=${st.derived.n1}`);
  startEngine(st.eng); st.parkBrake = false;
  run(st, ctl, 6);
  check('启动后发动机运转中', st.derived.engineRunning === true);
  check('启动后 N1 上升（>20%）', st.derived.n1 > 20, `n1=${st.derived.n1.toFixed(0)}`);
  check('启动后飞机开始滑行', st.derived.gsKt > 5, `gs=${st.derived.gsKt.toFixed(1)}`);
}

// ---------- 2. 地面状态与高度表同步 ----------
console.log('[2] 停在跑道上：高度表 = 机场标高，AGL ≈ 0');
for (const apId of ['zggg', 'vhhh', 'klax']) {
  const st = mkFlight('a320', apId);
  run(st, ctl0(), 1);
  const expectFt = st.ap.elevM * 3.28084;
  check(`${apId.toUpperCase()} 高度表 ${Math.round(expectFt)} ft（标高）`,
    Math.abs(st.derived.altFt - expectFt) < 3, `alt=${st.derived.altFt.toFixed(1)}`);
  check(`${apId.toUpperCase()} AGL ≈ 0`, Math.abs(st.derived.altAglM) < 0.5, `agl=${st.derived.altAglM.toFixed(2)}`);
  check(`${apId.toUpperCase()} 阶段为停机`, st.phase === 'parked', st.phase);
}

// ---------- 3-10. B738 完整飞行（逐项验收） ----------
console.log('[3] B738 完整飞行：滑跑→离地→爬升→收放架→襟翼→下降→着陆→滑跑→停机');
{
  const st = mkFlight('b738', 'zggg');
  const ac = st.ac;
  const ctl = ctl0();
  startEngine(st.eng); st.parkBrake = false;
  st.flapTarget = 5;
  const seen = { phases: new Set(), wheelSpinErr: -1, gearDoorOpen: false, gearTransitT: 0, compPeak: 0, compSettled: -1, gearLockedUp: false };
  let phase = 'roll', gearCmdT = -1, gearDoneT = -1, prevGearPos = 1, maxGearStep = 0, t = 0;
  const startHdg = st.heading;
  const wrapDeg = d => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
  let done = false, shutDownOk = false;
  // 驾驶逻辑与 tests/fdm.test.mjs 中已验证的 autoFly 同构（减速→进近分段），
  // 这里只叠加 V3.0 的验收采样（轮胎/收放架/悬架/阶段）
  for (let i = 0; i < 60 * 900 && !done; i++) {
    const d = st.derived, agl = d.altAglM;
    seen.phases.add(st.phase);
    // 轮胎滚动：ω 应等于 地速/半径（接地滑跑时采样）
    if (st.onGround && d.gsKt > 20) {
      const expect = (d.gsKt * 0.514444) / ac.gearRadiusM;
      seen.wheelSpinErr = Math.abs(st.wheelRadPerS - expect) / expect;
    }
    if (gearCmdT >= 0 && gearDoneT < 0) {
      seen.gearTransitT = t - gearCmdT;
      maxGearStep = Math.max(maxGearStep, Math.abs(st.gearPos - prevGearPos));
      if (st.gearMech && st.gearMech.door > 0.5 && st.gearPos > 0.05 && st.gearPos < 0.95) seen.gearDoorOpen = true;
      if (st.gearPos <= 0.02) { gearDoneT = t; seen.gearLockedUp = d.gearLocked === 'up'; }
    }
    prevGearPos = st.gearPos;
    if (st.stats.touchdown) {
      seen.compPeak = Math.max(seen.compPeak, st.gearComp);
    }
    if (phase === 'roll') {
      ctl.throttle = 1;
      ctl.rudder = Math.max(-1, Math.min(1, wrapDeg(startHdg - st.heading) * 0.06));
      if (!st.onGround) phase = 'climb';
      else if (d.iasKt >= ac.rotateKt) ctl.elevator = Math.max(-1, Math.min(1, (12 - st.pitch) * 0.12));
      else ctl.elevator = 0;
    } else if (phase === 'climb') {
      ctl.throttle = Math.max(0.55, Math.min(1, 1.15 - Math.max(0, agl - 150) / 300));
      if (agl > 15 && gearCmdT < 0) { st.gearTarget = 0; gearCmdT = t; }
      if (d.iasKt > 90) st.flapTarget = 0;
      const tp = Math.max(-6, Math.min(12, (300 - agl) * 0.04));
      ctl.elevator = Math.max(-1, Math.min(1, (tp - st.pitch) * 0.12));
      if (agl > 240) phase = 'turn';
    } else if (phase === 'turn') {
      ctl.throttle = 0.6;
      const target = (startHdg + 180) % 360;
      const err = wrapDeg(target - st.heading);
      const tr = Math.abs(err) > 12 ? 25 : 0;
      ctl.aileron = Math.max(-1, Math.min(1, (tr - st.roll) * 0.5));
      ctl.elevator = Math.max(-1, Math.min(1, (2 - st.pitch) * 0.12));
      if (Math.abs(err) <= 12) phase = 'descend';
    } else if (phase === 'descend') {
      ctl.aileron = Math.max(-1, Math.min(1, (0 - st.roll) * 0.06));
      const vref = ac.vrefKt;
      if (d.iasKt > vref * 1.45) {
        ctl.throttle = 0;
        if (d.iasKt < 250) st.flapTarget = 15;
        if (d.iasKt < vref * 1.55) st.gearTarget = 1;
        const tp = Math.max(-2, Math.min(6, (250 - agl) * 0.03));
        ctl.elevator = Math.max(-1, Math.min(1, (tp - st.pitch) * 0.12));
      } else {
        st.gearTarget = 1;
        st.flapTarget = 30;
        ctl.throttle = agl > 25 ? 0.34 : 0.05;
        const tp = agl > 25 ? Math.max(-7, Math.min(2, -agl * 0.02)) : 4.5;
        ctl.elevator = Math.max(-1, Math.min(1, (tp - st.pitch) * 0.12));
      }
      if (st.onGround) phase = 'rollout';
    } else if (phase === 'rollout') {
      ctl.throttle = 0; ctl.brake = true; ctl.elevator = 0;
      if (d.gsKt < 0.5) {
        stopEngine(st.eng);
        run(st, ctl0(), 3);
        shutDownOk = st.derived.engineRunning === false;
        // 静压采样点：完全停稳后（升力≈0，法向力≈全重），悬架应回到静压量
        seen.compSettled = st.gearComp;
        done = true;
      }
    }
    stepFlight(st, ctl, DT);
    t += DT;
    if (st.crashed) break;
  }
  check('全程未坠毁', !st.crashed, st.crashReason);
  check('轮胎角速度 = 地速/半径（误差 <15%）', seen.wheelSpinErr >= 0 && seen.wheelSpinErr < 0.15, `err=${(seen.wheelSpinErr * 100).toFixed(1)}%`);
  check('起飞滑跑阶段出现', seen.phases.has('takeoff'));
  check('离地爬升阶段出现', seen.phases.has('liftoff') || seen.phases.has('climb'));
  check('收起落架耗时 4~9 秒（真实机械行程）', gearDoneT > 0 && seen.gearTransitT > 4 && seen.gearTransitT < 9, `${seen.gearTransitT.toFixed(1)} s`);
  check('收放过程中舱门打开过', seen.gearDoorOpen);
  check('收放全过程无瞬时跳变（单步 <0.01）', maxGearStep > 0 && maxGearStep < 0.01, `maxStep=${maxGearStep.toFixed(4)}`);
  check('收起后锁定 up', gearDoneT > 0 && seen.gearLockedUp);
  check('进近/拉平阶段出现', seen.phases.has('approach') || seen.phases.has('flare'));
  check('接地有记录且下降率 <3.5 m/s', !!st.stats.touchdown && st.stats.touchdown.sinkMs < 3.5,
    st.stats.touchdown ? `${st.stats.touchdown.sinkMs.toFixed(2)} m/s` : '无接地');
  check('接地瞬间悬架压缩冲高（>0.8）', seen.compPeak > 0.8, `peak=${seen.compPeak.toFixed(2)}`);
  check('压缩随后回落到静压带（0.3~0.75）', seen.compSettled > 0.3 && seen.compSettled < 0.75, `settled=${seen.compSettled.toFixed(2)}`);
  check('着陆滑跑后停稳（地速 <0.5 kt）', done && st.derived.gsKt < 0.5, `gs=${st.derived.gsKt.toFixed(2)}`);
  check('停机后发动机已关车', shutDownOk);
  check('停稳时 AGL ≈ 0 且在地面', Math.abs(st.derived.altAglM) < 0.5 && st.onGround);
}

// ---------- 11. 地面方向控制 ----------
console.log('[4] 地面滑行方向控制');
{
  const st = mkFlight('c172', 'zggg');
  const ctl = ctl0(); startEngine(st.eng); st.parkBrake = false; ctl.throttle = 0.5;
  run(st, ctl, 6);
  const h0 = st.heading;
  ctl.rudder = 1;
  run(st, ctl, 4);
  const dh = ((st.heading - h0 + 540) % 360) - 180;
  check('滑行中蹬舵可改变航向（>3°）', dh > 3, `Δhdg=${dh.toFixed(1)}°`);
  check('转向时仍在地面、无侧滑穿地', st.onGround && Math.abs(st.derived.altAglM) < 0.5);
}

// ---------- 12. 襟翼档位/VFE/警告 ----------
console.log('[5] 襟翼速度限制与警告（低于限制不报警、超过才报警）');
{
  const ac = getAircraft('b738');
  check('B738 各档 VFE 数据（kt）', JSON.stringify(ac.vfeByStep) === JSON.stringify([0, 250, 250, 200, 165, 165]), JSON.stringify(ac.vfeByStep));
  const acA = getAircraft('a320');
  check('A320 各档 VFE 数据（kt）', JSON.stringify(acA.vfeByStep) === JSON.stringify([0, 230, 200, 185, 177]), JSON.stringify(acA.vfeByStep));

  // 低于限制：巡航中放襟翼 15（VFE 200），保持 190 kt，不应触发超速
  const st = mkFlight('b738', 'zggg');
  st.onGround = false; st.pos.y = 900; st.vel.z = -190 * 0.514444 / Math.sqrt(1.225 / 1.225);
  st.vel.z = -98; // 约 190 kt TAS（低空 IAS≈TAS）
  st.flapTarget = 15;
  const ctl = ctl0(); startEngine(st.eng); ctl.throttle = 0.55;
  run(st, ctl, 10, (s, c) => { c.elevator = Math.max(-1, Math.min(1, (2 - s.pitch) * 0.1)); });
  check('IAS 低于 VFE 时不触发襟翼超速', st.stats.flapOverspeed === false && st.derived.vfeOver === false,
    `ias=${st.derived.iasKt.toFixed(0)} vfe=${st.derived.vfeKt}`);

  // 超过限制：高速下放全襟翼（VFE 165），应触发超速并记录
  const st2 = mkFlight('b738', 'zggg');
  st2.onGround = false; st2.pos.y = 900; st2.vel.z = -115; // 约 224 kt
  st2.flapTarget = 40;
  const ctl2 = ctl0(); startEngine(st2.eng); ctl2.throttle = 0.6;
  run(st2, ctl2, 8, (s, c) => { c.elevator = Math.max(-1, Math.min(1, (2 - s.pitch) * 0.1)); });
  check('IAS 高于 VFE 时触发襟翼超速', st2.stats.flapOverspeed === true,
    `ias=${st2.derived.iasKt.toFixed(0)} vfe=${st2.derived.vfeKt}`);

  // A320 CONF 全行程时间（0→FULL 应约 9 秒）
  const st3 = mkFlight('a320', 'zggg');
  st3.onGround = false; st3.pos.y = 900;
  st3.flapTarget = 4;
  let tFull = -1, tt = 0;
  for (let i = 0; i < 60 * 20; i++) {
    stepFlight(st3, ctl0(), DT); tt += DT;
    if (st3.flapPos >= 3.98) { tFull = tt; break; }
  }
  check('A320 襟翼 0→FULL 约 6~12 秒', tFull > 6 && tFull < 12, `${tFull.toFixed(1)} s`);
  check('A320 襟翼位置不超出物理行程', st3.flapPos <= 4.001, `flap=${st3.flapPos.toFixed(2)}`);
}

// ---------- 13. 俯仰包线 ----------
console.log('[6] 俯仰控制：不能无限低头、无突然翻转');
{
  // A320 正常法则：满推杆俯仰应被保护在 -15° 附近
  const st = mkFlight('a320', 'zggg');
  st.onGround = false; st.pos.y = 1500; st.vel.z = -130;
  const ctl = ctl0(); startEngine(st.eng); ctl.throttle = 0.5; ctl.elevator = -1;
  let minPitch = 0;
  run(st, ctl, 10, (s) => { minPitch = Math.min(minPitch, s.pitch); });
  check('A320 满推杆俯仰不低于 -16°（包线保护）', minPitch >= -16, `min=${minPitch.toFixed(1)}°`);
  check('A320 保护过程中未坠毁/无 NaN', !st.crashed && Number.isFinite(st.pitch));

  // B738 直接法则：满推杆也不应翻转或跳变
  const st2 = mkFlight('b738', 'zggg');
  st2.onGround = false; st2.pos.y = 1500; st2.vel.z = -130;
  const ctl2 = ctl0(); startEngine(st2.eng); ctl2.throttle = 0.5; ctl2.elevator = -1;
  let minP2 = 0, maxJump = 0, prevP = 0;
  run(st2, ctl2, 10, (s) => {
    minP2 = Math.min(minP2, s.pitch);
    maxJump = Math.max(maxJump, Math.abs(s.pitch - prevP)); prevP = s.pitch;
  });
  check('B738 满推杆俯仰有下限（>-55°）', minP2 > -55, `min=${minP2.toFixed(1)}°`);
  check('B738 俯仰无单步跳变（<2°/步）', maxJump < 2, `jump=${maxJump.toFixed(2)}°`);
  check('B738 姿态无漂移翻转（|roll|<82）', Math.abs(st2.roll) <= 82, `roll=${st2.roll.toFixed(0)}°`);
}

// ---------- 14. 地形高度与碰撞 ----------
console.log('[7] 地形：高度场、AGL 与地形碰撞');
{
  check('机场原点地形为 0', terrainHeightAt(0, 0) === 0);
  const hill = HILLS[2];
  check('丘陵中心高度 = 设定值', Math.abs(terrainHeightAt(hill.x, hill.z) - hill.h) < 1,
    `${terrainHeightAt(hill.x, hill.z).toFixed(0)} vs ${hill.h}`);
  check('丘陵边缘高度 = 0', terrainHeightAt(hill.x + hill.r + 100, hill.z) === 0);

  // 从机场一侧以固定标高面高度 350 m 水平飞向 640 m 高的丘陵：
  // 地形在前方升起，飞机必须在山坡上接地/坠毁，而不是穿山而过掉到标高面
  const st = mkFlight('b738', 'zggg');
  const hRad = st.rwy.headingDeg * Math.PI / 180;
  const fwdW = { x: Math.sin(hRad), z: -Math.cos(hRad) };   // 跑道方向的世界系单位向量
  const startW = { x: hill.x - fwdW.x * 4500, z: hill.z - fwdW.z * 4500 };
  // 世界→局部（渲染变换的逆）
  st.pos.x = startW.x * Math.cos(hRad) + startW.z * Math.sin(hRad);
  st.pos.z = -startW.x * Math.sin(hRad) + startW.z * Math.cos(hRad);
  st.pos.y = 350;
  st.onGround = false; st.vel.z = -150; st.vel.x = 0; st.vel.y = 0;
  const ctl = ctl0(); startEngine(st.eng); ctl.throttle = 0.65;
  let maxTerrain = 0, contacted = false;
  for (let i = 0; i < 60 * 90; i++) {
    if (!st.onGround && !st.crashed) {
      // 保持标高面高度 350 m 水平飞行（地形判定的对照实验，不关任何物理）
      ctl.elevator = Math.max(-1, Math.min(1, ((350 - st.pos.y) * 0.02 - st.pitch) * 0.12));
    } else {
      contacted = true;
      ctl.throttle = 0; ctl.brake = true; ctl.elevator = 0;
      if (st.crashed || st.derived.gsKt < 0.5) break;
    }
    stepFlight(st, ctl, DT);
    maxTerrain = Math.max(maxTerrain, st.derived.terrainHM || 0);
    if (st.crashed) { contacted = true; break; }
  }
  check('航迹下方地形真实升起（>150 m）', maxTerrain > 150, `maxTerrain=${maxTerrain.toFixed(0)} m`);
  check('在山坡上接地或坠毁（未穿地）', contacted && st.derived.altAglM > -3,
    `agl=${st.derived.altAglM.toFixed(1)} onGround=${st.onGround} crashed=${st.crashed}`);
  check('接触点远高于机场标高面（>150 m）', st.pos.y > 150, `posY=${st.pos.y.toFixed(0)} m`);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
