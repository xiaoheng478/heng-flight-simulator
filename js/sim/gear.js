// HENG FLIGHT SIMULATOR — 起落架机械系统（V2.1）
// =====================================================================
// 纯函数模块：把物理层的 gearPos（1=放下锁定 / 0=收起锁定）翻译成渲染层需要
// 的机械量，并给出舱门/支柱/轮胎的分段动画，保证"不会瞬间消失"。
// 收放时序（两种方向共用同一套位置映射，因此天然连续、不会跳变）：
//   1 舱门打开        pos 1.00 → 0.92
//   2 支柱开始旋转    pos 0.92 → 0.30
//   3 轮胎进入舱内    pos 0.80 → 0.20
//   4 完全收回        pos 0.20 → 0.08
//   5 舱门关闭        pos 0.08 → 0.00
// 另含：轮胎滚动角、悬架压缩（弹簧-阻尼）、落地压缩回弹、锁定状态。
// =====================================================================

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

// 舱门开度：0=完全关闭，1=完全打开。中间行程全程打开，两端收口。
export function doorOpenness(gearPos, kind = 'main') {
  const p = clamp(gearPos, 0, 1);
  // 舱门行程占整个收放过程约 18%（6 s 收放 → 舱门开/关各约 1 s），先开、后关
  const openFrom = kind === 'nose' ? 0.88 : 0.82;
  const closedAt = kind === 'nose' ? 0.12 : 0.18;
  if (p >= openFrom) return smooth((1 - p) / (1 - openFrom) * 0.999 + 0.001);
  if (p <= closedAt) return smooth(p / closedAt);
  return 1;
}

// 支柱旋转量：0=收起位置，1=放下位置
export function strutExtension(gearPos) {
  // 支柱在舱门全开之后才转动（0.82 → 0.18），避免轮子刮舱门
  return smooth((clamp(gearPos, 0, 1) - 0.18) / 0.64);
}

// 一次性拿到所有机械量（渲染层每帧只调这个）
export function gearMechanism(gearPos, kind = 'main') {
  const p = clamp(gearPos, 0, 1);
  const door = doorOpenness(p, kind);
  const strut = strutExtension(p);
  // 轮胎入舱的额外下沉（随支柱旋转同步，避免轮子笔直穿过舱门）
  const wheelTuck = smooth((0.82 - p) / 0.64) * (kind === 'nose' ? 1 : 0.75);
  return {
    pos: p,
    door,                       // 0..1 舱门开度
    strut,                      // 0..1 支柱展开
    wheelTuck,                  // 0..1 轮胎收进舱内的额外位移
    locked: p >= 0.98 ? 'down' : p <= 0.02 ? 'up' : 'transit',
  };
}

// 悬架：弹簧-阻尼二阶系统。target 由法向载荷/重量给出，dt 用固定子步。
export function suspensionStep(state, target, dt, { k = 11, c = 4.2 } = {}) {
  const comp = Number.isFinite(state.comp) ? state.comp : 0;
  const vel = Number.isFinite(state.vel) ? state.vel : 0;
  const acc = (target - comp) * k - vel * c;
  const nv = vel + acc * dt;
  return { comp: clamp(comp + nv * dt, -0.05, 1), vel: nv };
}

// 轮胎滚动：地速 → 轮速（rad/s）与轮胎线速度
export function wheelSpin(gsMs, radiusM) {
  if (!(radiusM > 0)) return { radPerS: 0, contactMs: gsMs };
  return { radPerS: gsMs / radiusM, contactMs: gsMs };
}

// 轮胎初始为静止；接地瞬间（brake 前）由地面把轮胎"带转"，建模为快速加速
export function spinUp(radPerS, targetRadPerS, dt, grip = 26) {
  const d = targetRadPerS - radPerS;
  const step = Math.sign(d) * Math.min(Math.abs(d), grip * dt);
  return radPerS + step;
}

// 落地压缩目标：法向载荷 / 重量（起落架承担的部分），静置时约 0.55
export function compressionTarget(normalForceN, weightN) {
  if (!(weightN > 0)) return 0;
  return clamp((normalForceN / weightN) * 0.55, 0, 1);
}

// 状态提示（HUD / 驾驶舱 / 音效共用）
export function gearStatusText(mech, targetUp) {
  if (mech.locked === 'down') return targetUp ? '起落架锁定（放下）' : '起落架放下锁定';
  if (mech.locked === 'up') return '起落架收起锁定';
  return targetUp ? '起落架收起中…' : '起落架放下中…';
}
