// HENG FLIGHT SIMULATOR — 自动驾驶（V4.0）
// =====================================================================
// 基础自动驾驶：航向保持（HDG）、高度保持（ALT）、垂直速度（VS）、速度保持
// （SPD，油门 PI）、航路导航（LNAV，跟随航班计划航路点）。输出为对操纵量的
// 覆盖，与真机一致地受舵面作动速率与包线保护约束（在 fdm 内执行）。
// 空客机型接通时工作于电传法则之上；波音/C172 为同一基础 AP 逻辑（真机为
// 各自 AFDS/简单 AP，这里统一为基础型，如实标注）。
// =====================================================================

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapDeg = d => { while (d > 180) d -= 360; while (d < -180) d += 360; return d; };

export function createAutopilot() {
  return {
    on: false, hdg: false, alt: false, vs: false, spd: false, lnav: false,
    tgtHdgDeg: 0, tgtAltM: 0, tgtVsFpm: 0, tgtSpdKt: 0,
    _thrInt: 0.35,
  };
}

// 每物理步调用：按接通模式改写 ctl（不直接改飞行状态）
export function stepAutopilot(ap, st, ctl, dt) {
  if (!ap || !ap.on || st.onGround || st.crashed) return;
  const d = st.derived;
  if (!d || !Number.isFinite(d.iasKt) || !Number.isFinite(d.vsMs)) return;   // 状态未就绪时不动作
  if (ap.lnav && st.nav) ap.tgtHdgDeg = st.nav.brgToNext;

  if (ap.hdg || ap.lnav) {
    const err = wrapDeg(ap.tgtHdgDeg - st.heading);
    const tgtRoll = clamp(err * 0.9, -25, 25);
    ctl.aileron = clamp((tgtRoll - st.roll) * 0.055 - (st.rollRate || 0) * 0.004, -0.6, 0.6);
  }
  if (ap.alt || ap.vs) {
    let vsTgtMs;
    if (ap.vs) vsTgtMs = ap.tgtVsFpm * 0.00508;
    else vsTgtMs = clamp((ap.tgtAltM - (st.ap.elevM + st.pos.y)) * 0.06, -7, 7);
    const tgtPitch = clamp((vsTgtMs - d.vsMs) * 2.0, -9, 15);
    ctl.elevator = clamp((tgtPitch - st.pitch) * 0.16, -0.7, 0.7);
  }
  if (ap.spd) {
    const errKt = ap.tgtSpdKt - d.iasKt;
    ap._thrInt = clamp(ap._thrInt + errKt * 0.00005 * (dt * 60), 0, 0.95);
    ctl.throttle = clamp(ap._thrInt + errKt * 0.006, 0, 1);
  }
}
