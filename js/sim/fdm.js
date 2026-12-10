// HENG FLIGHT SIMULATOR — 飞行动力学模型 (FDM)
// =====================================================================
// 模型说明（近似模型，参数来自真实机型公开数据）：
// - 气动：升力/阻力由气动极曲线实时计算，升力系数随迎角线性增长并在临界
//   迎角后失速跌落；阻力 = 寄生阻力 + 诱导阻力 + 襟翼/起落架增量。
// - 飞行轨迹：升力使速度矢量以 L/(m·V) 的角速率向机头方向弯曲（向心），
//   重力/推力/阻力以矢量力积分改变速度大小与方向。升力不足（低速/失速）时
//   轨迹无法跟随机头、被重力拉下——失速表现由此自然产生，非脚本写死。
// - 推力：活塞机恒功率近似（推力随速度衰减），喷气机推力随空气密度衰减；
//   空气密度按 ISA 对流层公式随高度变化。地面效应：离地 <1 倍翼展时
//   诱导阻力降低、升力略增。
// - 地面：起落架支撑、滚动摩擦、刹车、前轮/方向舵转向、离地/接地判定、
//   接地垂直速度记录、重着陆/坠毁判定。风：地速 = 空速矢量 + 风矢量。
// 本模块无 DOM 依赖，可在 Node 中独立测试（见 tests/fdm.test.mjs）。
// 坐标：x=东，y=上，z=南（北为 -z）；航向 0=北，90=东，顺时针。
// 控制约定：elevator +1=拉杆（抬头），aileron +1=右压杆（右滚），
// rudder +1=右蹬舵（右转），throttle 0..1，brake 布尔。
// =====================================================================

import { createEngine, stepEngine, fuelState } from './engine.js';
import { windVector } from './weather.js';
import { updatePhase, PHASE_LABELS } from './phase.js';
import { clMaxAt, stallSpeedKt, vrKtAtWeight } from './perf.js';
import { controlLaw, LAW_LABELS, slew, authority, alphaProtect, loadProtect, bankProtect,
  stallResponse, pitchRateLimit } from './envelope.js';
import { groundContact, impactLevel, groundPitchLimits } from './ground.js';
import { gearMechanism, suspensionStep, wheelSpin, spinUp, compressionTarget } from './gear.js';
import { terrainHeightAt } from './terrain.js';
import { updateNav, cgFor } from './route.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI, KT = 0.514444, G = 9.80665;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function isaDensity(altMslM) {
  const h = Math.max(0, altMslM);
  if (h <= 11000) return 1.225 * Math.pow(1 - 2.2558e-5 * h, 4.256);
  // ISA 平流层（等温层）：密度指数衰减，标高 6341.6 m；11 km 处 ≈0.3639，
  // 与对流层公式连续。旧实现把高度钳在 11 km，巡航高度（约 11.9 km）的
  // 密度被高估、推力衰减不足（r24 M2）
  return 0.3639 * Math.exp(-(h - 11000) / 6341.6);
}

export function createFlight({ aircraft, airport, runway, fuelKg, weatherPreset, windDirDeg, assist = 1, plan = null, pax = null, cargoKg = null }) {
  const eng = createEngine(aircraft, fuelKg);
  // V4.0：载荷由航班设置决定（乘客 84 kg/人 + 货物），未提供时用机型典型载荷
  const payloadKg = (pax !== null || cargoKg !== null)
    ? Math.max(0, (pax || 0) * 84 + (cargoKg || 0))
    : (Number.isFinite(aircraft.payloadKg) ? aircraft.payloadKg : (aircraft.id === 'c172' ? 170 : 15400));
  const cgMac = plan ? plan.checks.cgMac
    : (pax !== null || cargoKg !== null) ? cgFor(aircraft, pax || 0, cargoKg || 0)
    : (aircraft.cgBaseMac || 25);
  return {
    ac: aircraft, ap: airport, rwy: runway, wx: weatherPreset, windDirDeg,
    eng, payloadKg, plan, cgMac, nav: null, _wptIdx: 1,
    pos: { x: 0, y: 0, z: -70 },        // 出生点在跑道入口内 70 m，整机落在跑道面上；y = 离地高度 AGL（米）
    vel: { x: 0, y: 0, z: 0 },        // 对地速度
    pitch: 0, roll: 0, heading: runway.headingDeg,
    pitchRate: 0, rollRate: 0, yawRate: 0,
    assist: clamp(assist, 0, 2),      // 飞行辅助等级：0 关闭 / 1 标准 / 2 强
    disturb: { roll: 0, yaw: 0 },      // 记录最近一次“非操纵”扰动量（供调试面板解释偏移来源）
    onGround: true,
    gearPos: 1, gearTarget: 1,
    flapPos: 0, flapTarget: 0,
    parkBrake: true,
    spoilerArmed: true,     // V5.1：扰流板预位（落地/刹车自动放出）
    trim: 0,                // V5.1：俯仰配平 −2..+2（每档 7% 杆量偏置）
    crashed: false, crashReason: '',
    damaged: false,
    gearUpLanding: false,
    t: 0,
    stats: {
      airborneTime: 0, totalTime: 0, distanceM: 0,
      maxAltMsl: airport.elevM, maxSpeedKt: 0,
      touchdown: null,
      stallTime: 0, stallEvents: 0, overspeed: false, wasAirborne: false,
      maxLoadFactor: 0, excessLoad: false, highAoaTime: 0, takeoffSpeedKt: 0,
      takeoffRollDistanceM: 0, landingRollDistanceM: 0, maxClimbFpm: 0,
      flapOverspeed: false, vrCallout: false, vrefCallout: false, flareCallout: false,
      phaseTimes: {}, phaseLog: [],
      events: [],
    },
    derived: {},
    _stallLatch: false, _eo: null, _alpha: 0, _V: 0, _stalled: false,
    _nz: 1, _alphaCrit: 15, _excessLatch: false,
    phase: 'parked', phaseTime: 0, _tdHold: 0, _flapOverLatch: false,
    terrainH: 0, agl: 0,      // V3.0：地形高度与真实离地高度（米）
    // ---- V2.1 操纵链/包线/起落架机械状态（渲染、仪表、音效共用） ----
    elevPos: 0, ailerPos: 0, rudPos: 0,      // 舵面实际位置（经作动器速率限制）
    law: 'direct', protAlpha: false, protLoad: false, protBank: false,
    susp: { comp: 0.55, vel: 0 }, gearComp: 0.55, wheelRadPerS: 0, wheelAngle: 0,   // 出生即静压（V4.0：避免开局下沉一下）
    gearMech: null, contactPoint: null, buffet: 0,
  };
}

export function massKg(st) {
  return st.ac.emptyKg + st.payloadKg + st.eng.fuelKg;
}

// 导出机体系基向量（供渲染层对齐模型姿态）：f=机头，r=右翼，u=机身上
export function getBasis(st) {
  const psi = st.heading * D2R, th = st.pitch * D2R, ph = st.roll * D2R;
  const fh = { x: Math.sin(psi), y: 0, z: -Math.cos(psi) };
  const rh = { x: Math.cos(psi), y: 0, z: Math.sin(psi) };
  const uh = { x: rh.y * fh.z - rh.z * fh.y, y: rh.z * fh.x - rh.x * fh.z, z: rh.x * fh.y - rh.y * fh.x };
  const f = {
    x: fh.x * Math.cos(th) + uh.x * Math.sin(th),
    y: fh.y * Math.cos(th) + uh.y * Math.sin(th),
    z: fh.z * Math.cos(th) + uh.z * Math.sin(th),
  };
  const r = {
    x: rh.x * Math.cos(ph) - uh.x * Math.sin(ph),
    y: rh.y * Math.cos(ph) - uh.y * Math.sin(ph),
    z: rh.z * Math.cos(ph) - uh.z * Math.sin(ph),
  };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  return { f, r, u };
}

// 跑道局部系（-Z 为跑道方向）中的航向基向量：
// pos/vel 全部按跑道局部系积分，heading 仍是绝对航向，两者差一个跑道航向。
export function getLocalBasis(st) {
  const psi = (st.heading - st.rwy.headingDeg) * D2R, th = st.pitch * D2R, ph = st.roll * D2R;
  return basisFrom(psi, th, ph);
}
function basisFrom(psi, th, ph) {
  const fh = { x: Math.sin(psi), y: 0, z: -Math.cos(psi) };
  const rh = { x: Math.cos(psi), y: 0, z: Math.sin(psi) };
  const uh = { x: rh.y * fh.z - rh.z * fh.y, y: rh.z * fh.x - rh.x * fh.z, z: rh.x * fh.y - rh.y * fh.x };
  const f = {
    x: fh.x * Math.cos(th) + uh.x * Math.sin(th),
    y: fh.y * Math.cos(th) + uh.y * Math.sin(th),
    z: fh.z * Math.cos(th) + uh.z * Math.sin(th),
  };
  const r = {
    x: rh.x * Math.cos(ph) - uh.x * Math.sin(ph),
    y: rh.y * Math.cos(ph) - uh.y * Math.sin(ph),
    z: rh.z * Math.cos(ph) - uh.z * Math.sin(ph),
  };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  return { f, r, u };
}
// 世界风矢量（x=东，z=南）转到跑道局部系：必须用 worldToLocal 的旋转
// （route.js，世界→本地）。旧实现误用 localToWorld 的矩阵，旋转方向反了：
// 逆风变顺风、侧风镜像（r24 F1）
export function windToLocal(wv, headingDeg) {
  const h = headingDeg * D2R, c = Math.cos(h), sn = Math.sin(h);
  return { x: wv.x * c + wv.z * sn, z: -wv.x * sn + wv.z * c, speedMs: wv.speedMs, fromDeg: wv.fromDeg };
}

function logEvent(st, text) {
  st.stats.events.push({ t: Math.round(st.stats.totalTime), text });
}

export function stepFlight(st, ctl, dt) {
  const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / sub;
  for (let i = 0; i < sub; i++) stepOnce(st, ctl, h);
  // 先更新导航再算 derived，derived.nav 才是本帧数据（r24 L3；updateNav
  // 读的 derived.gsKt 仍是上一帧值，对 ETA/VNAV 估算无碍）
  if (st.plan) updateNav(st);
  updateDerived(st);
  // 阶段状态机依赖 derived（地速/升降率），算完再把结果回填到 derived
  updatePhase(st, dt, st.derived);
  st.derived.phase = st.phase;
  st.derived.phaseLabel = PHASE_LABELS[st.phase] || st.phase;
  st.derived.phaseTime = st.phaseTime || 0;
  return st;
}

// 将单位矢量 v 朝目标单位矢量 t 旋转至多 maxAng 弧度，返回新单位矢量
export function rotateToward(v, t, maxAng) {
  const dot = clamp(v.x * t.x + v.y * t.y + v.z * t.z, -1, 1);
  const ang = Math.acos(dot);
  if (ang < 1e-6 || maxAng <= 0) return { ...v };
  if (maxAng >= ang) return { ...t };
  const s = Math.sin(ang);
  // 近反向（ang≈π）时 s≈0，slerp 系数爆掉、结果是抵消后的垃圾值（r24 M6）
  if (s < 1e-6) return { ...v };
  const a = Math.sin(ang - maxAng) / s, b = Math.sin(maxAng) / s;
  return {
    x: v.x * a + t.x * b,
    y: v.y * a + t.y * b,
    z: v.z * a + t.z * b,
  };
}

// 跑道局部系 → 世界系（与渲染端同一旋转），查地形高度并刷新 AGL
function updateTerrain(st) {
  const th = -st.rwy.headingDeg * D2R;
  const wx = st.pos.x * Math.cos(th) + st.pos.z * Math.sin(th);
  const wz = st.pos.z * Math.cos(th) - st.pos.x * Math.sin(th);
  st.terrainH = terrainHeightAt(wx, wz);
  // V4.0：目的地机场地面（标高差）——接近目的地时地面过渡到该机场标高。
  // r24 F3：旧实现 7 km 内一步硬切且用 Math.max，目的地更低时永远切不过去
  // （如 KLAX→RJTT 标高差 −32 m 被吞，飞机在目的地浮在标高面上方）；
  // 改 6–9 km 线性混合且允许负值。
  if (st.plan && st.plan.destLocal) {
    const dd = Math.hypot(st.pos.x - st.plan.destLocal.x, st.pos.z - st.plan.destLocal.z);
    if (dd < 9000) {
      const k = clamp((9000 - dd) / 3000, 0, 1);
      st.terrainH = st.terrainH * (1 - k) + st.plan.destGroundRelM * k;
    }
  }
  st.agl = st.pos.y - st.terrainH;
}

function stepOnce(st, ctl, dt) {
  const ac = st.ac;
  st.t += dt;
  st.stats.totalTime += dt;
  if (st.crashed) { st.vel.x = st.vel.y = st.vel.z = 0; return; }

  // --- 地形高度 / 真实离地高度（V3.0）：pos 是跑道局部系，渲染时按跑道航向
  // 旋到世界系（main.js 的 applyAxisAngle(UP, -heading)），这里做同一变换查地形 ---
  updateTerrain(st);

  // --- 发动机与作动机构 ---
  const eo = stepEngine(ac, st.eng, ctl.throttle, dt);
  st._eo = eo;
  // 襟翼收放速率：角度制机型 6°/s；A320 的 CONF 是档位制，约 2 秒/档（0.45 档/s）
  const flapRate = ac.flapMode === 'conf' ? 0.45 : 6;
  // 目标与实际位置都钳在本机型物理行程内：调用方传错目标（如把角度值传给
  // 档位制机型）也不会把襟翼开出物理范围（V3.0 鲁棒性修复）
  const flapMax = Math.max(...(ac.flapSteps || [0]));
  const flapTgt = clamp(st.flapTarget || 0, 0, flapMax);
  st.flapPos = clamp(st.flapPos + clamp(flapTgt - st.flapPos, -flapRate * dt, flapRate * dt), 0, flapMax);
  if (!ac.gearFixed) {
    // 重量-on-轮（WOW）安全锁：地面未离地时起落架不可收起
    if (st.onGround && st.gearTarget < 1) { st.gearTarget = 1; st.wowLocked = true; }
    const gStep = dt / 6;
    st.gearPos += clamp(st.gearTarget - st.gearPos, -gStep, gStep);
  } else st.gearPos = 1;

  // --- 风 / 相对气流 / 大气 ---
  // V4.0：风随高度变化（边界层）：地面风速为预设值，3000 m 以上增强约 50%
  const wvRaw = windVector(st.wx, st.windDirDeg, st.t);
  const wAltF = 1 + Math.min(Math.max(st.pos.y, 0), 3000) / 3000 * 0.5;
  const wv = windToLocal({ x: wvRaw.x * wAltF, z: wvRaw.z * wAltF }, st.rwy.headingDeg);
  const va = { x: st.vel.x - wv.x, y: st.vel.y, z: st.vel.z - wv.z };
  const V = Math.hypot(va.x, va.y, va.z);
  const altMsl = st.ap.elevM + st.pos.y;
  const rho = isaDensity(altMsl);
  const m = massKg(st);
  const W = m * G;

  // --- 机体系基向量（跑道局部系） ---
  const { f, r, u } = getLocalBasis(st);

  // --- 迎角 / 侧滑 ---
  let alpha = st.onGround ? st.pitch : 0, beta = 0;
  if (V > 3) {
    const vf = va.x * f.x + va.y * f.y + va.z * f.z;
    const vu = va.x * u.x + va.y * u.y + va.z * u.z;
    const vr = va.x * r.x + va.y * r.y + va.z * r.z;
    alpha = Math.atan2(-vu, Math.max(vf, 0.1)) * R2D;
    beta = Math.asin(clamp(vr / V, -1, 1)) * R2D;
  }

  // --- 气动系数 ---
  const S = ac.wingAreaM2, AR = (ac.wingSpanM * ac.wingSpanM) / S;
  const maxFlap = Math.max(...ac.flapSteps);
  const flapFrac = maxFlap > 0 ? st.flapPos / maxFlap : 0;
  const clAlpha = (ac.clMax - 0.25) / (15 * D2R);
  const alphaCrit = 15 + flapFrac * 2;
  // 升力曲线在临界前 3° 开始饱和（真实机翼升力斜率衰减），避免"高迎角悬停"假平衡
  const alphaCl = alpha <= alphaCrit - 3 ? alpha : (alphaCrit - 3) + (alpha - (alphaCrit - 3)) * 0.35;
  let cl = 0.25 + clAlpha * alphaCl * D2R + flapFrac * (ac.clMaxFlaps - ac.clMax) * 0.9;
  // 失速：升力衰减 + 抖振 + 翼尖下沉，由 envelope.stallResponse 统一给出
  const stallResp = stallResponse(alpha, alphaCrit, st.roll);
  let stalled = stallResp.stalled;
  if (stalled) cl *= stallResp.liftScale;
  if (alpha < -12) cl = Math.max(cl, -0.9);
  st._stallNow = stallResp;
  let cd = ac.cd0 + (cl * cl) / (Math.PI * AR * ac.oswald)
    + flapFrac * 0.045
    + (!ac.gearFixed ? 0.021 * st.gearPos : 0);
  cd *= st.wx.cdFactor;
  if (st.agl < ac.wingSpanM && st.agl >= 0) {           // 地面效应（按真实离地高度）
    const ge = 0.72 + 0.28 * (st.agl / ac.wingSpanM);
    cd = ac.cd0 + (cd - ac.cd0) * ge;
    cl *= 1.05;
  }
  st._clMaxNow = clMaxAt(ac, flapFrac);
  st._rhoNow = rho;
  const q = 0.5 * rho * V * V;
  const lift = q * S * cl;
  const drag = q * S * cd;
  // 法向过载 nz ≈ 升力/重力（结构限制在 ac.loadLimit；运输类 +2.5g，轻型机更高）
  const nz = W > 0 ? lift / W : 0;
  st._nz = nz;
  st._alphaCrit = alphaCrit;
  if (Math.abs(nz) > st.stats.maxLoadFactor) st.stats.maxLoadFactor = Math.abs(nz);
  const loadLimit = Number.isFinite(ac.loadLimit) ? ac.loadLimit : 2.5;
  if (!st.onGround && Math.abs(nz) > loadLimit) {
    st.stats.excessLoad = true;
    if (!st._excessLatch) {
      st._excessLatch = true;
      logEvent(st, `过载超限（${Math.abs(nz).toFixed(1)} g，限制 ${loadLimit} g）`);
      st.damaged = true;
    }
  } else if (!st.onGround && Math.abs(nz) < loadLimit * 0.7) {
    st._excessLatch = false;
  }

  // --- 襟翼结构速度限制（VFE）：超速放襟翼真实会损坏襟翼 ---
  {
    const steps = ac.flapSteps || [0];
    // 用实际襟翼位置找最近档位（flapTarget 可能是中间值，直接 indexOf 会得到 -1）
    let idx = 0;
    for (let k = 0; k < steps.length; k++) {
      if (Math.abs(steps[k] - st.flapPos) < Math.abs(steps[idx] - st.flapPos)) idx = k;
    }
    const vfeStep = Array.isArray(ac.vfeByStep) ? ac.vfeByStep[idx] : 0;
    const vfe = vfeStep > 0 ? vfeStep : ac.vneKt;
    st._vfeKt = vfe;
    st._flapIdx = idx;
    const iasNow = (V * Math.sqrt(rho / 1.225)) / KT;
    if (idx > 0 && iasNow > vfe) {
      if (!st._flapOverLatch) {
        st._flapOverLatch = true;
        st.stats.flapOverspeed = true;
        st.damaged = true;
        logEvent(st, `襟翼超速（表速 ${Math.round(iasNow)} kt，当前档位限制 ${vfe} kt）`);
      }
    } else if (idx > 0 && iasNow < vfe - 8) {
      st._flapOverLatch = false;
    }
  }

  // --- 推力 ---
  let thrust = 0;
  if (eo.thrust01 > 0.005) {
    if (ac.engineKind === 'jet') {
      thrust = ac.maxThrustN * eo.thrust01 * Math.pow(rho / 1.225, 0.85);
    } else {
      const speedFactor = clamp(26 / Math.max(V, 7), 0.32, 1);
      thrust = ac.maxThrustN * eo.thrust01 * speedFactor * Math.pow(rho / 1.225, 0.9);
    }
  }
  // V4.0 反推：喷气机型、地面、发动机运转时可用，反推力约为最大推力的 30%
  st.reverse = !!(ctl.reverse && ac.engineKind === 'jet' && st.onGround && eo.running);
  if (st.reverse) thrust = -ac.maxThrustN * 0.30 * Math.max(0.25, eo.out01);

  // --- 姿态动力学（V2.1：舵面作动器 → 速率限制 → 包线保护 → 气动响应） ---
  const qRefKt = Number.isFinite(ac.qRefKt) ? ac.qRefKt : (ac.id === 'c172' ? 30 : 75);
  const qRef = 0.5 * 1.225 * Math.pow(qRefKt * KT, 2);
  const eff = clamp(q / qRef, 0, 1.15);
  const maxPitchRate = Number.isFinite(ac.pitchRateMax) ? ac.pitchRateMax : 13;
  const maxRollRate = Number.isFinite(ac.rollRateMax) ? ac.rollRateMax : 38;

  // 控制法则：电传机型在损坏/超限/失速时降级，机械传动机型恒为直接法则
  const law = controlLaw(ac, { damaged: st.damaged, excessLoad: !!st.stats.excessLoad, stall: !!st._stalled });
  st.law = law;
  const protOn = law === 'normal';

  // 舵面作动：按住不放只按作动器速率偏转，松手回中立，输入量不会累积
  // V5.1：配平（trim）作为杆量偏置叠加在升降舵指令上，真机就是用手轮把杆位搬走
  const trimBias = (st.trim || 0) * 0.07;
  st.elevPos = slew(st.elevPos || 0, clamp((ctl.elevator || 0) + trimBias, -1, 1), dt, Number.isFinite(ac.elevRatePctPerS) ? ac.elevRatePctPerS : 3.2);
  st.ailerPos = slew(st.ailerPos || 0, ctl.aileron, dt, Number.isFinite(ac.ailRatePctPerS) ? ac.ailRatePctPerS : 4.4);
  st.rudPos = slew(st.rudPos || 0, ctl.rudder, dt, Number.isFinite(ac.rudRatePctPerS) ? ac.rudRatePctPerS : 3.4);

  // 包线保护：只压制会越界的输入，不接管飞机（直接法则下完全不介入）
  let elevEff = st.elevPos;
  st.protAlpha = false; st.protLoad = false; st.protBank = false;
  const alphaProtDeg = alphaCrit - 2.5;
  if (protOn) {
    const ap = alphaProtect(elevEff, alpha, alphaProtDeg, alphaCrit + 1, true);
    elevEff = ap.cmd; if (ap.limited) st.protAlpha = true;
    const lp = loadProtect(elevEff, nz, loadLimit, true, 0.92);
    elevEff = lp.cmd; if (lp.limited) st.protLoad = true;
  }
  const authNow = authority(V / KT, qRefKt, 0.16, 1.25);
  const rateCap = pitchRateLimit(V / KT, maxPitchRate, qRefKt);
  const alphaTrim = 3 + flapFrac * 1.5 - ctl.throttle * 1.2;
  let pitchAcc;
  if (st.onGround) {
    pitchAcc = elevEff * maxPitchRate * authNow - st.pitchRate * 3.0;
  } else {
    // 升降舵效能随空速变化；松杆后由迎角回中力矩（气动稳定性）自然收敛
    pitchAcc = elevEff * maxPitchRate * (0.45 + 0.55 * authNow)
      - (alpha - alphaTrim) * 0.62 * Math.min(1.1, authNow)
      - st.pitchRate * 2.3;
    if (stalled) pitchAcc -= 11 * Math.min(1, (alpha - alphaCrit) / 6 + 0.4);
    if (stallResp.buffet > 0) pitchAcc += Math.sin(st.t * 42) * stallResp.buffet * 3.2;   // 失速抖振
  }
  st.pitchRate = clamp(st.pitchRate + pitchAcc * dt, -rateCap, rateCap);

  // --- 滚转稳定性（上反角效应 + 辅助） ---
  // 真实飞机的机翼上反角会提供恢复力矩：松开压杆后坡度自然衰减到 0，
  // 而不是像旧版那样只剩 0.06 的微弱阻尼、带着 1° 坡度一直盘旋。
  // 系数取“满舵仍能压到 30° 以上坡度”的量级：过大反而压不出坡度、转弯迟钝
  const dihedral = 0.8 + st.assist * 0.45;              // 1/deg：坡度恢复力矩（上反角效应）
  const rollDamp = 2.9 + st.assist * 0.35;               // 1/s：滚转阻尼
  let ailEff = st.ailerPos;
  if (protOn && !st.onGround) {
    const bp = bankProtect(ailEff, st.roll, 67, true);
    ailEff = bp.cmd; if (bp.limited) st.protBank = true;
  }
  let rollAcc = ailEff * maxRollRate * (0.2 + 0.8 * eff) - st.rollRate * rollDamp
    - st.roll * (st.onGround ? 4 : dihedral * Math.min(1, eff));
  // 失速翼尖下沉：气流分离不对称产生的滚转偏置（降低迎角后自然消失）
  if (!st.onGround && stallResp.buffet > 0) {
    rollAcc += stallResp.rollBias * Math.sin(st.t * 27 + 1.3) * 0.6;
  }
  // 强辅助额外抵消小坡度（等效自动配平），关闭辅助则完全靠气动
  if (!st.onGround && st.assist >= 2 && Math.abs(ctl.aileron) < 0.02) rollAcc -= st.roll * 1.2;
  st.rollRate = clamp(st.rollRate + rollAcc * dt, -90, 90);
  {
    // V2.1：俯仰姿态不用"固定上限"糊，而是电传包线（正常法则 30/-15）+ 地面几何约束
    const gLim = groundPitchLimits(ac, st.gearPos);
    const pMin = st.onGround ? Math.max(protOn ? -15 : -45, gLim.min) : (protOn ? -15 : -45);
    const pMax = st.onGround ? Math.min(protOn ? 30 : 60, gLim.max) : (protOn ? 30 : 60);
    st.pitch = clamp(st.pitch + st.pitchRate * dt, pMin, pMax);
    if (st.pitch <= pMin + 1e-6 && st.pitchRate < 0) st.pitchRate = 0;
    if (st.pitch >= pMax - 1e-6 && st.pitchRate > 0) st.pitchRate = 0;
  }
  st.roll = clamp(st.roll + st.rollRate * dt, -82, 82);
  if (st.onGround) st.roll *= Math.max(0, 1 - 8 * dt);
  st.disturb.roll = ctl.aileron === 0 ? st.roll : 0;     // 无输入时残留坡度即“非操纵因素”
  if (!st.onGround) {
    const turnRate = (G * Math.tan(clamp(st.roll, -75, 75) * D2R)) / Math.max(V, 12) * R2D;
    // 偏航速率状态：方向舵产生偏航加速度，松舵后由偏航阻尼衰减（不再一次性写死航向）
    // 偏航：方向舵产生偏航角加速度（满舵约 1.5°/s 稳定偏航率），松舵后由偏航阻尼收敛
    const yawAcc = st.rudPos * 4.0 * eff - st.yawRate * 2.6;
    st.yawRate = clamp(st.yawRate + yawAcc * dt, -40, 40);
    st.heading = (st.heading + (turnRate + st.yawRate) * dt + 360) % 360;
    st.disturb.yaw = Math.abs(ctl.rudder) < 0.02 ? st.yawRate : 0;
  }

  if (st.onGround) {
    stepGround(st, ctl, dt, { thrust, drag, lift, W, m, V });
  } else {
    stepAir(st, ctl, dt, { thrust, drag, lift, W, m, V, va, wv, f, stalled, alpha, alphaCrit });
  }

  // --- 位置积分 ---
  st.pos.x += st.vel.x * dt;
  st.pos.y += st.vel.y * dt;
  st.pos.z += st.vel.z * dt;

  // --- 机体几何接触（V2.1）：由最低接触点决定接地，机头/机翼/机身不能穿地 ---
  updateTerrain(st);   // 位置已积分，按新位置刷新地形/AGL 再判接触
  const contact = groundContact(ac, {
    posY: st.agl, pitchDeg: st.pitch, rollDeg: st.roll, gearPos: st.gearPos,
  });
  st.contactPoint = contact.point || null;
  if (!st.onGround && contact.touching) {
    st.pos.y += contact.depth;                       // 把最低接触点放回地面
    const sink = Math.max(0, -st.vel.y);
    const gsKt = Math.hypot(st.vel.x, st.vel.z) / KT;
    const gearDown = st.gearPos > 0.85;
    const imp = impactLevel(sink, gsKt, contact.isWheel && gearDown, st.roll);
    st.stats.touchdown = {
      sinkMs: sink, speedKt: gsKt, latDevM: st.pos.x, distFromThresholdM: -st.pos.z,
      atTime: st.stats.totalTime, nz: Math.abs(st._nz || 1),
      point: contact.point, gearDown,
    };
    if (!gearDown) st.gearUpLanding = true;
    // V4.0：到达判定——在目的地机场 6 km 内接地即完成航班
    if (st.plan && !st.stats.arrived) {
      const dd = Math.hypot(st.pos.x - st.plan.destLocal.x, st.pos.z - st.plan.destLocal.z);
      if (dd < 6000) { st.stats.arrived = true; logEvent(st, `到达目的地 ${st.plan.destIcao}`); }
    }
    if (imp.level === 'crash') { st.crashed = true; st.crashReason = imp.reason; logEvent(st, '坠毁：' + imp.reason); }
    else if (imp.level === 'hard') { st.damaged = true; logEvent(st, imp.reason); }
    else logEvent(st, imp.reason);
    st.onGround = true;
    st.vel.y = 0;
    st._tdHold = 2.0;      // 接地后保留 2 秒「接地」阶段
    st.phase = 'touchdown';
    st.susp = { comp: 1.0, vel: 1.4 };               // 落地瞬间悬架压到底再回弹
    st.stats.touchdownAt = st.stats.totalTime;
  } else if (st.onGround && contact.touching) {
    st.pos.y += contact.depth;                       // 地面支撑：保持最低点贴地
    // 地面滑跑时机体非轮胎部位触地（擦尾/擦翼尖/擦发动机）算损伤
    if (!contact.isWheel && !st._scrapeLogged) {
      st._scrapeLogged = true; st.damaged = true;
      logEvent(st, `${contact.point} 触地擦伤`);
    }
  }
  // 高度下限按地形相对：目的地标高低于出发场时 pos.y 合法地为负
  // （如 RJTT 相对 KLAX 为 −32 m），旧 −6 m 硬地板会把飞机弹离地面（r24 F3）
  if (st.agl < -50) st.pos.y = st.terrainH - 50;

  // --- 起落架机械 / 悬架 / 轮胎滚动（渲染、仪表、音效同源） ---
  const mech = gearMechanism(st.gearPos, 'main');
  st.gearMech = mech;
  st.gearMechNose = gearMechanism(st.gearPos, 'nose');   // 前起落架舱门口更窄，时序单独一套
  const normalForce = st.onGround ? Math.max(0, W - lift) : 0;
  const compTarget = st.onGround ? compressionTarget(normalForce, W) : 0;
  st.susp = suspensionStep(st.susp || { comp: 0, vel: 0 }, compTarget, dt);
  st.gearComp = st.susp.comp;
  const wTarget = st.onGround
    ? wheelSpin(Math.hypot(st.vel.x, st.vel.z), ac.gearRadiusM || 0.5).radPerS : 0;
  st.wheelRadPerS = spinUp(st.wheelRadPerS || 0, wTarget, dt, st.onGround ? 40 : 2);
  st.wheelAngle = (st.wheelAngle || 0) + st.wheelRadPerS * dt;
  st.buffet = stallResp.buffet;

  // --- 统计 ---
  const gs = Math.hypot(st.vel.x, st.vel.z);
  st.stats.distanceM += gs * dt;
  const spdKt = V / KT;
  if (spdKt > st.stats.maxSpeedKt) st.stats.maxSpeedKt = spdKt;
  if (altMsl > st.stats.maxAltMsl) st.stats.maxAltMsl = altMsl;
  if (!st.onGround && spdKt > ac.vneKt) st.stats.overspeed = true;
  st._alpha = alpha; st._V = V; st._stalled = stalled && !st.onGround;
  st._alphaHigh = alpha > alphaCrit - 4 && !st._stalled;
  if (st._alphaHigh && !st.onGround) st.stats.highAoaTime += dt;
  if (st._alphaHigh && !st.onGround && !st.stats.highAoaLogged) {
    st.stats.highAoaLogged = true;
    logEvent(st, `迎角偏大（${alpha.toFixed(1)}°，临界 ${alphaCrit.toFixed(0)}°）`);
  }
}

function stepGround(st, ctl, dt, P) {
  const { thrust, drag, lift, W, m } = P;
  const gndSpd = Math.hypot(st.vel.x, st.vel.z);
  // 地面转向（前轮+方向舵）
  const steerAuthority = clamp(gndSpd / 6, 0, 1) * (1 - clamp(gndSpd / 90, 0, 0.55));
  if (gndSpd > 0.3) {
    st.heading = (st.heading + ctl.rudder * 14 * steerAuthority * dt + 360) % 360;
  }
  // 轮胎侧向约束：地面速度方向向机头方向对齐
  if (gndSpd > 0.1) {
    const curDir = Math.atan2(st.vel.x, -st.vel.z);
    const wantDir = (st.heading - st.rwy.headingDeg) * D2R;
    let diff = wantDir - curDir;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const nd = curDir + diff * clamp(6 * dt, 0, 1);
    st.vel.x = Math.sin(nd) * gndSpd;
    st.vel.z = -Math.cos(nd) * gndSpd;
  }
  const relH = (st.heading - st.rwy.headingDeg) * D2R;
  const fwdX = Math.sin(relH), fwdZ = -Math.cos(relH);
  const fwdSpd = st.vel.x * fwdX + st.vel.z * fwdZ;
  const normalF = Math.max(0, W - lift);
  let aFwd = thrust / m;
  if (P.V > 1) aFwd -= (drag / m) * clamp(fwdSpd / P.V, -1, 1);
  // V5.1：扰流板预位且在刹车时，额外卸掉一部分升力（真机落地 spoiler 会把
  // 升力打掉、把重量压到轮子上），并增加气动阻力
  const spoilerOut = !!(st.spoilerArmed && (ctl.brake || st.parkBrake || st._tdRecent));
  const resist = 0.021 * normalF / m
    + (ctl.brake ? 3.1 * (normalF / W || 0) : 0)
    + (st.parkBrake ? 5.0 : 0)
    + (spoilerOut ? 0.9 : 0);
  let newFwd = fwdSpd + aFwd * dt;
  if (newFwd > 0) newFwd = Math.max(0, newFwd - resist * dt * (fwdSpd !== 0 || aFwd <= resist ? 1 : 0));
  if (fwdSpd === 0 && aFwd <= resist) newFwd = 0;
  if (newFwd < 0) newFwd = Math.min(0, newFwd + resist * dt);
  const dv = newFwd - fwdSpd;
  st.vel.x += fwdX * dv;
  st.vel.z += fwdZ * dv;
  st.vel.y = 0;
  // 离地判定
  if (lift >= W * 0.99 && (st.pitch > 2 || P.V > st.ac.vrefKt * KT * 1.3)) {
    st.onGround = false;
    st.vel.y = Math.max(st.vel.y, 0.8); // 起落架卸载的初始上升速度，避免同一步内被判接地
    if (!st.stats.wasAirborne) {
      st.stats.takeoffSpeedKt = P.V / KT;
      logEvent(st, '离地起飞');
    }
    st.stats.wasAirborne = true;
  }
}

function stepAir(st, ctl, dt, P) {
  const { thrust, drag, lift, m, V, va, wv, f, stalled, alpha, alphaCrit } = P;
  st.stats.airborneTime += dt;
  if (stalled) {
    st.stats.stallTime += dt;
    if (!st._stallLatch) { st.stats.stallEvents++; st._stallLatch = true; logEvent(st, '失速警告'); }
  } else if (alpha < alphaCrit - 3) st._stallLatch = false;

  let nva = va;
  if (V > 3) {
    // 升力弯曲轨迹：相对气流方向以 L/(mV) 角速率向机头方向旋转
    const dirA = { x: va.x / V, y: va.y / V, z: va.z / V };
    const omega = clamp(lift / (m * V), 0, 1.4);
    const nd = rotateToward(dirA, f, omega * dt);
    nva = { x: nd.x * V, y: nd.y * V, z: nd.z * V };
  }
  // 矢量力：推力（沿机头）+ 阻力（沿 -气流）+ 重力
  const ax = thrust * f.x / m, ay = thrust * f.y / m - G, az = thrust * f.z / m;
  let dx = 0, dy = 0, dz = 0;
  if (V > 0.1) { const k = -drag / (m * V); dx = k * nva.x; dy = k * nva.y; dz = k * nva.z; }
  nva = { x: nva.x + (ax + dx) * dt, y: nva.y + (ay + dy) * dt, z: nva.z + (az + dz) * dt };
  st.vel.x = nva.x + wv.x;
  st.vel.y = nva.y;
  st.vel.z = nva.z + wv.z;
}

function updateDerived(st) {
  const V = st._V || 0;
  const altMsl = st.ap.elevM + st.pos.y;
  const rho = isaDensity(altMsl);
  const fs = fuelState(st.eng);
  st.derived = {
    iasKt: (V * Math.sqrt(rho / 1.225)) / KT,
    tasKt: V / KT,
    gsKt: Math.hypot(st.vel.x, st.vel.z) / KT,
    altMslM: altMsl,
    altFt: altMsl * 3.28084,
    altAglM: st.agl || 0,          // V3.0：真实离地高度（地形之上）
    terrainHM: st.terrainH || 0,   // V3.0：当前地形高度（相对机场标高面）
    cgMac: st.cgMac || 25,         // V4.0：重心 %MAC
    cgOut: !!st.ac.cgMacRange && (st.cgMac < st.ac.cgMacRange[0] || st.cgMac > st.ac.cgMacRange[1]),
    nav: st.nav || null,           // V4.0：航路导航状态（航路点/剩余距离/ETA）
    arrived: !!st.stats.arrived,
    vsMs: st.vel.y,
    vsFpm: st.vel.y * 196.85,
    heading: st.heading, pitch: st.pitch, roll: st.roll,
    alphaDeg: st._alpha || 0,
    alphaCrit: st._alphaCrit || 15,
    alphaHigh: !!st._alphaHigh,
    stalled: !!st._stalled,
    // 地面静止时升力≈0，但重量由起落架承担，显示 1.0 g 更符合仪表含义
    loadFactor: (st.onGround && st._V < 5) ? 1 : (st._nz || 0),
    loadLimit: Number.isFinite(st.ac.loadLimit) ? st.ac.loadLimit : 2.5,
    maxLoadFactor: st.stats.maxLoadFactor || 0,
    excessLoad: !!st.stats.excessLoad,
    onGround: st.onGround,
    rpm: st._eo ? st._eo.rpmDisplay : 0,
    n1: st._eo ? st._eo.n1Pct : 0,
    engineOn: st.eng.on,
    engineRunning: st._eo ? st._eo.running : false,
    fuelKg: st.eng.fuelKg, fuelFrac: fs.frac, fuelLow: fs.low, fuelEmpty: fs.empty,
    gearPos: st.gearPos, flapDeg: st.flapPos,
    gearMech: st.gearMech, gearMechNose: st.gearMechNose || st.gearMech,
    massKg: massKg(st),
    // 航迹角（对地，含风）：vel 是跑道本地系，本地方位必须加回跑道航向
    // 才是真航迹角（与 r23 N1 的 brgToNext 同病，r24 F5）；与航向不同即
    // 说明被侧风带走，而不是操纵残留
    trackDeg: (Math.hypot(st.vel.x, st.vel.z) < 0.3
      ? st.heading
      : ((Math.atan2(st.vel.x, -st.vel.z) / D2R + st.rwy.headingDeg) % 360 + 360) % 360),
    driftDeg: (Math.hypot(st.vel.x, st.vel.z) < 0.3
      ? 0
      : (((Math.atan2(st.vel.x, -st.vel.z) / D2R) - (st.heading - st.rwy.headingDeg) + 540) % 360) - 180),
    yawRate: st.yawRate || 0,
    assist: st.assist,
    // ---- 第二阶段：V 速、构型限制、性能与阶段 ----
    flapIdx: st._flapIdx || 0,
    vfeKt: st._vfeKt || st.ac.vneKt,
    vfeOver: !!st._flapOverLatch,
    stallKt: stallSpeedKt({
      weightKg: massKg(st), rho: st._rhoNow || rho, S: st.ac.wingAreaM2,
      clMax: st._clMaxNow || st.ac.clMax,
    }),
    vrKt: vrKtAtWeight(st.ac, massKg(st)),
    v1Kt: Number.isFinite(st.ac.v1Kt) ? st.ac.v1Kt : 0,
    v2Kt: Number.isFinite(st.ac.v2Kt) ? st.ac.v2Kt : 0,
    egtC: st._eo ? st._eo.egtC : 0,
    ffKgH: st._eo ? st._eo.ffKgH : 0,
    takeoffRollDistanceM: st.stats.takeoffRollDistanceM || 0,
    landingRollDistanceM: st.stats.landingRollDistanceM || 0,
    maxClimbFpm: st.stats.maxClimbFpm || 0,
    // ---- V2.1：操纵链 / 包线 / 起落架机械 ----
    law: st.law || 'direct',
    lawLabel: LAW_LABELS[st.law || 'direct'],
    protAlpha: !!st.protAlpha, protLoad: !!st.protLoad, protBank: !!st.protBank,
    buffet: st.buffet || 0,
    elevPos: st.elevPos || 0, ailerPos: st.ailerPos || 0, rudPos: st.rudPos || 0,
    gearDoor: st.gearMech ? st.gearMech.door : 0,
    gearStrut: st.gearMech ? st.gearMech.strut : 1,
    gearLocked: st.gearMech ? st.gearMech.locked : 'down',
    gearComp: st.gearComp || 0,
    wheelAngle: st.wheelAngle || 0,
    contactPoint: st.contactPoint || null,
    phase: st.phase || 'parked',
    phaseLabel: PHASE_LABELS[st.phase || 'parked'],
    phaseTime: st.phaseTime || 0,
  };
}
