// HENG FLIGHT SIMULATOR — 起飞/着陆性能估算（第二阶段）
// =====================================================================
// 说明：这是「按手册参考值标定」的经验公式，不是试飞数据拟合：
// - 起飞滑跑距离以机型手册的参考值（MTOW、海平面、无风）为基准，按重量的平方、
//   空气密度的倒数、以及逆风/顺风的分量做缩放；
// - 着陆滑跑距离以手册参考值为基准，按接地速度与参考速度之比的平方、顺风分量缩放；
// - 用途是让玩家看到「跑道够不够、滑跑多长」，并与手册量级对比，不作为真实性能数据。
// 纯函数、无 DOM 依赖，可在 Node 中独立测试（见 tests/phase.test.mjs）。

const KT = 0.514444;

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// 当前构型的最大升力系数（干净 → 全襟翼按襟翼位置线性插值）
export function clMaxAt(ac, flapFrac) {
  const clean = Number.isFinite(ac.clMax) ? ac.clMax : 1.6;
  const full = Number.isFinite(ac.clMaxFlaps) ? ac.clMaxFlaps : clean;
  return clean + (full - clean) * clamp(flapFrac, 0, 1);
}

// 实时失速速度（表速 kt）：Vs = sqrt(2W / (rho · S · CLmax))，随重量/密度/襟翼变化
export function stallSpeedKt({ weightKg, rho, S, clMax }) {
  if (!(weightKg > 0) || !(rho > 0) || !(S > 0) || !(clMax > 0)) return 0;
  const vsMs = Math.sqrt((2 * weightKg * 9.80665) / (rho * S * clMax));
  // 真空速 → 表速（密度修正）
  return (vsMs * Math.sqrt(rho / 1.225)) / KT;
}

// 抬轮速度随重量修正：VR ∝ sqrt(W)，限制在参考值的 ±15% 内
export function vrKtAtWeight(ac, weightKg) {
  const vr = Number.isFinite(ac.vrKt) ? ac.vrKt : (Number.isFinite(ac.rotateKt) ? ac.rotateKt : 60);
  const mtow = Number.isFinite(ac.mtowKg) && ac.mtowKg > 0 ? ac.mtowKg : 1;
  const scale = clamp(Math.sqrt(Math.max(weightKg, 1) / mtow), 0.85, 1.15);
  return vr * scale;
}

// 起飞滑跑距离（米）：基准 × 重量² × 密度⁻¹ × 风速项
export function takeoffRollM({ ac, weightKg, rho, headwindMs = 0, vrKt }) {
  const ref = Number.isFinite(ac.takeoffRollM) ? ac.takeoffRollM : 300;
  const wRatio = clamp(weightKg / (ac.mtowKg || weightKg), 0.5, 1.25);
  const dRatio = clamp(1.225 / Math.max(rho, 0.3), 0.6, 1.6);
  const vr = (Number.isFinite(vrKt) ? vrKt : 60) * KT;
  const windRatio = vr > 1 ? clamp(((vr - headwindMs) / vr) ** 2, 0.35, 1.9) : 1;
  return ref * wRatio * wRatio * dRatio * windRatio;
}

// 着陆滑跑距离（米）：基准 × (Vtouch/Vref)² × 风分量项，刹车系数可缩放到 70%~100%
export function landingRollM({ ac, touchdownKt, tailwindMs = 0, brakeEff = 1 }) {
  const ref = Number.isFinite(ac.landingRollM) ? ac.landingRollM : 300;
  const vref = Number.isFinite(ac.vrefKt) && ac.vrefKt > 0 ? ac.vrefKt : 60;
  const vRatio = clamp(touchdownKt / vref, 0.6, 2.2);
  // 风项下限 0.85：逆风（tailwindMs 为负）应缩短滑跑，旧下限 1 把逆风收益整段砍掉（r22 修复 M9）
  const tw = clamp(1 + tailwindMs / 12, 0.85, 1.6);
  return ref * vRatio * vRatio * tw / clamp(brakeEff, 0.6, 1);
}

// 跑道余量检查：可用长度 = 跑道全长 - 入口内偏移；需要长度 = 滑跑 × 裕度
export function runwayCheck({ needM, availableM, margin = 1.15 }) {
  const need = needM * margin;
  const ratio = availableM > 0 ? need / availableM : 9;
  return {
    needM: Math.round(need),
    availableM: Math.round(availableM),
    ok: ratio <= 1,
    tight: ratio > 0.85 && ratio <= 1,
    ratio,
  };
}
