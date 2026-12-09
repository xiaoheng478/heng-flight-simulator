// HENG FLIGHT SIMULATOR — 飞行包线与控制法则（V2.1）
// =====================================================================
// 本模块是纯函数库，没有 DOM/渲染依赖，供 fdm.js 调用并由 Node 单测覆盖。
// 设计原则（对齐"操纵限制"与"包线保护"的区分）：
//   · 操纵限制 = 飞机/结构本身就做不到的部分（舵面速率、舵面行程、载荷上限），
//     任何法则下都生效，飞行员能摸到但摸不过去。
//   · 包线保护 = 电传飞行控制法则（A320 正常/备用法则）额外压制会超出迎角、
//     载荷、坡度、速度限制的输入；直接法则不提供保护（只剩操纵限制）。
// =====================================================================

export const LAW_LABELS = {
  normal: '正常法则',
  alternate: '备用法则',
  direct: '直接法则',
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 机型是否具备电传包线保护：只有 A320 这类电传机型在正常法则下才有
export function hasFlyByWire(ac) {
  return !!(ac && ac.fbw);
}

// 当前控制法则。损坏/超限/失速会降级，与 A320 的法则降级逻辑一致（简化实现）
export function controlLaw(ac, flags = {}) {
  if (!hasFlyByWire(ac)) return 'direct';
  if (flags.stall || flags.severeDamage) return 'direct';
  if (flags.damaged || flags.excessLoad || flags.hydraulicLoss) return 'alternate';
  return 'normal';
}

// 舵面作动器速率限制：按住不放最多按这个速率偏转，不会瞬间满舵
export function slew(cur, cmd, dt, ratePerS) {
  const maxStep = Math.max(0, ratePerS) * dt;
  const d = clamp(cmd, -1, 1) - cur;
  return cur + clamp(d, -maxStep, maxStep);
}

// 操纵效能：动压比（低速舵面"没劲"、高速"很灵"），带上下限避免极端
export function authority(vKt, refKt, floor = 0.18, ceil = 1.35) {
  if (!(refKt > 0)) return 1;
  const r = (vKt / refKt) ** 2;
  return clamp(r, floor, ceil);
}

// 迎角保护（A320 正常法则的核心）：接近 alphaProt 时拉杆权限线性衰减，
// 到 alphaMax 完全压住。返回被限制后的杆量与是否触发了保护。
export function alphaProtect(cmd, alphaDeg, alphaProtDeg, alphaMaxDeg, enabled) {
  if (!enabled || !(alphaMaxDeg > alphaProtDeg)) return { cmd, limited: false };
  if (alphaDeg <= alphaProtDeg) return { cmd, limited: false };
  const k = clamp((alphaMaxDeg - alphaDeg) / (alphaMaxDeg - alphaProtDeg), 0, 1);
  if (cmd <= 0) return { cmd, limited: false };
  return { cmd: cmd * k, limited: true };
}

// 载荷因数保护：接近结构限制时限制继续拉杆（避免把机翼拉坏）
export function loadProtect(cmd, nz, limit, enabled, ratio = 0.9) {
  if (!enabled || !(limit > 0)) return { cmd, limited: false };
  if (cmd <= 0 || nz <= limit * ratio) return { cmd, limited: false };
  const k = clamp((limit - nz) / (limit * (1 - ratio)), 0, 1);
  return { cmd: cmd * k, limited: true };
}

// 坡度保护（A320 正常法则限制最大坡度 67°，这里按比例收副翼）
export function bankProtect(cmd, rollDeg, limitDeg, enabled) {
  if (!enabled) return { cmd, limited: false };
  const a = Math.abs(rollDeg);
  if (a <= limitDeg * 0.85) return { cmd, limited: false };
  if (Math.sign(cmd) !== Math.sign(rollDeg)) return { cmd, limited: false };
  const k = clamp((limitDeg - a) / (limitDeg * 0.15), 0, 1);
  return { cmd: cmd * k, limited: true };
}

// 失速后的气动表现：升力衰减、抖振幅度、翼尖下沉偏置（右翼先失速更常见）
export function stallResponse(alphaDeg, alphaCritDeg, rollDeg) {
  const over = alphaDeg - alphaCritDeg;
  if (over <= 0) return { stalled: false, liftScale: 1, buffet: 0, rollBias: 0, sink: 0 };
  const liftScale = clamp(1 - over * 0.055, 0.42, 1);
  const buffet = clamp(over * 0.22, 0.05, 1);
  // 翼尖下沉：坡度越大越容易进一步滚转（气流分离不对称），近似建模
  const rollBias = (0.9 + Math.abs(rollDeg) * 0.012) * buffet;
  return { stalled: true, liftScale, buffet, rollBias, sink: buffet * 0.35 };
}

// 速度包线：返回当前速度相对 Vmin/Vmax 的越界程度（供告警与保护判断）
export function speedEnvelope(iasKt, vminKt, vneKt) {
  return {
    below: iasKt < vminKt,
    above: iasKt > vneKt,
    marginMin: iasKt - vminKt,
    marginMax: vneKt - iasKt,
  };
}

// 俯仰角速度上限：随空速变化（低速时气动阻尼小，允许略大的角速率；
// 高速时动压大、同样的舵量会产生更大角加速度，因此上限收紧）
export function pitchRateLimit(vKt, baseRate, refKt) {
  const r = clamp((vKt / Math.max(refKt, 1)) ** 0.5, 0.55, 1.5);
  return baseRate / r;
}
