// HENG FLIGHT SIMULATOR — 自动驾驶（V5.1：LOC / G/S / APP 进近模式）
// =====================================================================
// 模式：
//   AP 主开关       —— 离地即可接通（不再要求某个高度）；地面时只预位不接管
//   HDG             —— 航向保持
//   ALT / VS        —— 高度保持 / 垂直速度
//   VNAV（V5.3）    —— 过 TOD 后按下降剖面指令垂直速度导引（优先级 G/S > VS > VNAV > ALT）
//   SPD             —— 速度保持（自动油门 PI）
//   NAV (LNAV)      —— 跟随航班计划航路点
//   LOC / G/S / APP —— 航向道截获 / 下滑道跟踪 / 同时进近
// 输出只改写操纵量 ctl，真正的姿态变化仍由 fdm 与包线保护产生，因此
// "AP 接通但飞机不动" 不可能发生——若 fdm 不给舵面权限，飞机就会有反应。
// 空客机型接通时工作于电传法则之上；波音/C172 用同一基础 AP（真机为各自
// AFDS/简单 AP，这里统一为基础型，如实标注）。
// =====================================================================

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapDeg = d => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };
const GS_TAN = Math.tan(3 * Math.PI / 180);   // 标准 3° 下滑道

export function createAutopilot() {
  return {
    on: false, hdg: false, alt: false, vs: false, spd: false, lnav: false,
    app: false, loc: false, gs: false,
    tgtHdgDeg: 0, tgtAltM: 0, tgtVsFpm: 0, tgtSpdKt: 0,
    armed: false,        // 地面按 AP：预位，离地后自动接管
    locCaptured: false, gsCaptured: false,
    vnavReleased: false, // A1：VNAV 曾导引并已交还纵向控制
    disconnectReason: '', // A2：最近一次自动断开原因（如 'STALL'）
    _thrInt: 0.35,
  };
}

/** 跑道中心线横向偏差（米，右正）与距跑道入口距离（米） */
function runwayGeom(st) {
  const rwy = st.rwy;
  if (!rwy) return null;
  return {
    hdg: rwy.headingDeg,
    lateralM: st.pos.x,                 // 出生与滑跑都在跑道本地系，x 即横向偏移
    distToThrM: Math.max(0, -st.pos.z), // z 向跑道内为负
  };
}

// 每物理步调用：按接通模式改写 ctl（不直接改飞行状态）
export function stepAutopilot(ap, st, ctl, dt) {
  if (!ap || !ap.on || st.crashed) return;
  // 地面只预位不接管：真机 AP 也不能在地面接管俯仰
  if (st.onGround) { ap.armed = true; return; }
  ap.armed = false;
  const d = st.derived;
  if (!d || !Number.isFinite(d.iasKt) || !Number.isFinite(d.vsMs)) return;
  // A2：失速时 AP 立即断开、交还飞行员（真机 AP 在失速警告时同样脱开）。
  // 人工大操纵断开在 main.js 已有，这里不重复（r24）
  if (d.stalled) { disconnectAutopilot(ap); ap.disconnectReason = 'STALL'; return; }

  // A7：LOC/G-S 的几何只对出发跑道成立（runwayGeom 按本地系原点跑道算）。
  // 有飞行计划且已远离出发场（本地系距原点 >20 km）时这组导引是垃圾
  // 数据：不写目标，回落到 LNAV/HDG/ALT 等其他模式（r24）
  const farFromField = !!(st.plan && Math.hypot(st.pos.x, st.pos.z) > 20000);

  // ---- 横向：LOC > LNAV > HDG ----
  let hdgTgt = null;
  if ((ap.loc || ap.app) && !farFromField) {
    const g = runwayGeom(st);
    if (g) {
      // 航向道：横向偏差越大修正越大（限 ±25°），真机为波束比例导引
      const corr = clamp(-g.lateralM * 0.55, -25, 25);
      hdgTgt = g.hdg + corr;
      if (Math.abs(g.lateralM) < 25) ap.locCaptured = true;
    }
  }
  if (hdgTgt === null && ap.lnav && st.nav) {
    ap.tgtHdgDeg = st.nav.brgToNext;
    hdgTgt = ap.tgtHdgDeg;
  }
  if (hdgTgt === null && ap.hdg) hdgTgt = ap.tgtHdgDeg;
  if (hdgTgt !== null) {
    const err = wrapDeg(hdgTgt - st.heading);
    const tgtRoll = clamp(err * 0.9, -25, 25);
    ctl.aileron = clamp((tgtRoll - st.roll) * 0.055 - (st.rollRate || 0) * 0.004, -0.6, 0.6);
  }

  // ---- 纵向：G/S > VS > VNAV > ALT ----
  let vsTgtMs = null;
  const wasVnavEngaged = !!ap._vnavEngaged;   // 上一步 VNAV 是否在导引（A1 交还判定）
  ap._vnavEngaged = false;
  if ((ap.gs || ap.app) && !farFromField) {
    const g = runwayGeom(st);
    if (g) {
      // 下滑道：目标高度 = 距入口距离×tan3°，是相对跑道标高面的高度，
      // 误差基准必须用同口径的 st.pos.y（场面相对高度）。r22 曾改用
      // st.agl（H4），但 agl 是地形相对高度：进近航路下方地形起伏会直接
      // 污染误差——下方有 200 m 高地形时，在正确下滑道上也会误判低了
      // 200 m 而指令爬升。r24 更正回 pos.y；agl 只供近地逻辑使用。
      const tgtAlt = g.distToThrM * GS_TAN;
      const errM = tgtAlt - st.pos.y;
      if (Math.abs(errM) < 120) ap.gsCaptured = true;
      const gsMs = (d.gsKt || 140) * 0.5144;
      vsTgtMs = clamp(gsMs * GS_TAN + errM * 0.35, -6, 2);
    }
  }
  if (vsTgtMs === null && ap.vs) vsTgtMs = ap.tgtVsFpm * 0.00508;
  if (vsTgtMs === null && st.vnav && st.vnav.active && (d.gsKt || 0) >= 50) {
    // VNAV 下降导引（V5.3）：已过 TOD 且剖面可行时，按 VNAV 指令垂直速度
    // 下降（钳制在 ±3000 fpm 内）；到达目标进近高度附近交还高度保持，
    // 避免在目标高度以下继续压低头。飞行员显式 VS 优先于 VNAV。
    const altFt = (st.ap.elevM + st.pos.y) * 3.28084;
    if (altFt > st.vnav.targetAltFt + 150) {
      vsTgtMs = clamp(st.vnav.cmdVsFpm, -3000, 0) * 0.00508;
      ap._vnavEngaged = true;
      ap.vnavReleased = false;
    } else if (wasVnavEngaged) {
      // A1：VNAV 交还纵向控制时，若 ALT 接通，把 ALT 目标改设为当前
      // MSL 高度——否则 ALT 会把飞机爬回 VNAV 接管前的旧巡航目标（r24）
      if (ap.alt) ap.tgtAltM = st.ap.elevM + st.pos.y;
      ap.vnavReleased = true;
    }
  }
  if (vsTgtMs === null && ap.alt) {
    vsTgtMs = clamp((ap.tgtAltM - (st.ap.elevM + st.pos.y)) * 0.06, -7, 7);
  }
  if (vsTgtMs !== null) {
    const tgtPitch = clamp((vsTgtMs - d.vsMs) * 2.0, -9, 15);
    ctl.elevator = clamp((tgtPitch - st.pitch) * 0.16, -0.7, 0.7);
  }

  // ---- 速度：自动油门 ----
  if (ap.spd) {
    const errKt = ap.tgtSpdKt - d.iasKt;
    ap._thrInt = clamp(ap._thrInt + errKt * 0.00005 * (dt * 60), 0, 0.95);
    ctl.throttle = clamp(ap._thrInt + errKt * 0.006, 0, 1);
  } else if (ap.app || ap.gs) {
    // 进近未接自动油门时，保持一个保守的慢车偏上推力，避免掉速失速；
    // 但只在离地 60 m 以上生效——低空拉平阶段飞行员收油门是正常操作，
    // AP 不得把油门顶回去（r24 A3）
    if ((st.agl ?? st.pos.y) > 60 && ctl.throttle < 0.25) ctl.throttle = 0.25;
  }
}

/** 断开全部模式（人工大操纵、落地、关车时调用） */
export function disconnectAutopilot(ap) {
  if (!ap) return;
  ap.on = false; ap.hdg = ap.alt = ap.vs = ap.spd = ap.lnav = false;
  ap.app = ap.loc = ap.gs = false;
  ap.locCaptured = ap.gsCaptured = false;
  ap.armed = false;
  ap._vnavEngaged = false;
  ap.vnavReleased = false;
  ap.disconnectReason = '';
}

/** 一行文字摘要（HUD / 抽屉共用） */
export function apSummary(ap) {
  if (!ap) return '';
  if (!ap.on) return ap.armed ? 'AP 预位（离地接管）' : '';
  const p = [];
  if (ap.app) p.push('APP');
  else { if (ap.loc) p.push('LOC'); if (ap.gs) p.push('G/S'); }
  if (ap.lnav) p.push('NAV');
  if (ap._vnavEngaged) p.push('VNAV');
  if (ap.hdg) p.push(`HDG ${String(((Math.round(ap.tgtHdgDeg) % 360) + 360) % 360).padStart(3, '0')}`);
  if (ap.alt) p.push(`ALT ${Math.round(ap.tgtAltM * 3.28084)}`);
  if (ap.vs) p.push(`VS ${ap.tgtVsFpm > 0 ? '+' : ''}${ap.tgtVsFpm}`);
  if (ap.spd) p.push(`SPD ${ap.tgtSpdKt}`);
  return p.join(' ');
}
