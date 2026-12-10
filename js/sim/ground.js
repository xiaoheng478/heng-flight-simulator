// HENG FLIGHT SIMULATOR — 地面接触几何（V2.1）
// =====================================================================
// 目的：让"接地"由真实机体几何决定，而不是只看一个 pos.y 阈值。
// 每个机型定义若干接触点（相对"轮线"的高度 dy、纵向偏移 dz、横向偏移 dx），
// 按当前俯仰/坡度换算成世界高度，最低点触及地面即为接触；由此可以分别判定
// 轮胎接地、机尾擦地、翼尖擦地、发动机擦地、机腹着陆、机头扎地。
// 坐标：dz 向前为正（机头方向），dx 向右为正，dy 在轮线之上为正。
// 说明：这是工程近似（刚体接触点），不追求轮胎形变级别的精度。
// =====================================================================

const D2R = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 每个机型的接触点（单位：米）。gear=true 的点在起落架放下时有效。
// 按机型缓存（r23 N15）：接触点只取决于机型数据，旧实现每次呼叫新建
// 阵列与对象，而 lowestContact/groundContact 在物理步里高频呼叫。
const _pointsCache = new WeakMap();
function pointsFor(ac) {
  let pts = _pointsCache.get(ac);
  if (!pts) { pts = buildPoints(ac); _pointsCache.set(ac, pts); }
  return pts;
}
function buildPoints(ac) {
  const L = ac.lengthM || 30, S = ac.wingSpanM || 30;
  const gh = ac.gearHeightM || 3.4;            // 轮线到机身中心线的近似高度
  const halfL = L / 2;
  if (ac.id === 'c172') {
    return [
      { id: 'noseGear', dz: halfL * 0.62, dx: 0, dy: 0, gear: true, wheel: true },
      { id: 'mainL', dz: -halfL * 0.22, dx: -1.05, dy: 0, gear: true, wheel: true },
      { id: 'mainR', dz: -halfL * 0.22, dx: 1.05, dy: 0, gear: true, wheel: true },
      { id: 'propTip', dz: halfL * 1.02, dx: 0, dy: 0.55, gear: false },
      { id: 'wingtipL', dz: -halfL * 0.15, dx: -S / 2, dy: 0.9, gear: false },
      { id: 'wingtipR', dz: -halfL * 0.15, dx: S / 2, dy: 0.9, gear: false },
      { id: 'tail', dz: -halfL * 1.02, dx: 0, dy: 0.8, gear: false },
    ];
  }
  // 运输类（A320 / B738）：前起落架在前、主起落架在重心后
  return [
    { id: 'noseGear', dz: halfL * 0.36, dx: 0, dy: 0, gear: true, wheel: true },
    { id: 'mainL', dz: -halfL * 0.12, dx: 2.2, dy: 0, gear: true, wheel: true },
    { id: 'mainR', dz: -halfL * 0.12, dx: -2.2, dy: 0, gear: true, wheel: true },
    { id: 'noseBody', dz: halfL * 0.5, dx: 0, dy: gh * 0.55, gear: false },
    { id: 'engineL', dz: halfL * 0.12, dx: S * 0.19, dy: gh * 0.28, gear: false },
    { id: 'engineR', dz: halfL * 0.12, dx: -S * 0.19, dy: gh * 0.28, gear: false },
    { id: 'wingtipL', dz: -halfL * 0.1, dx: S / 2, dy: gh * 0.62, gear: false },
    { id: 'wingtipR', dz: -halfL * 0.1, dx: -S / 2, dy: gh * 0.62, gear: false },
    // 机尾点：后机身有上翘（upsweep），尾锥下缘离地远高于 0.45·gh——
    // A320/B738 实际擦尾角约 11°，反推 dy ≈ tan(11°)×尾距 ≈ 0.85·gh 量级。
    // V3.0 修复：旧值 0.45·gh 让飞机在地面俯仰上限（6°）内就"擦尾"，
    // 离地瞬间被误判成机体触地坠毁。
    { id: 'tail', dz: -halfL * 0.95, dx: 0, dy: gh * 0.85, gear: false },
    { id: 'belly', dz: 0, dx: 0, dy: 0.6, gear: false },
  ];
}

// 某点在当前姿态下的离地高度（米）
export function pointHeight(p, { posY, pitchDeg, rollDeg, dzExtra = 0 }) {
  const th = pitchDeg * D2R, ph = rollDeg * D2R;
  return posY + p.dy * Math.cos(th) + (p.dz + dzExtra) * Math.sin(th) - p.dx * Math.sin(ph);
}

// 返回当前姿态下最低的接触点（只考虑当前展开的起落架）
export function lowestContact(ac, { posY, pitchDeg, rollDeg, gearPos }) {
  const pts = pointsFor(ac).filter(p => !p.gear || gearPos > 0.85);
  let best = null;
  for (const p of pts) {
    const h = pointHeight(p, { posY, pitchDeg, rollDeg });
    if (!best || h < best.height) best = { ...p, height: h };
  }
  return best;
}

// 地面接触判定 + 穿地量。airborne=false 表示已在地面滑跑。
// 返回：{ touching, point, depth, isWheel, penetration }
export function groundContact(ac, s) {
  const low = lowestContact(ac, s);
  if (!low) return { touching: false, point: null, depth: 0, isWheel: false };
  const touching = low.height <= 0;
  return {
    touching,
    point: low.id,
    isWheel: !!low.wheel,
    depth: touching ? -low.height : 0,
    clearance: Math.max(0, low.height),
  };
}

// 地面姿态限制：机头不能扎地、机尾不能擦地（等效为起落架支柱/尾橇约束）。
// 返回允许的俯仰范围（度，抬头为正）。
export function groundPitchLimits(ac, gearPos) {
  const L = ac.lengthM || 30;
  const gh = ac.gearHeightM || 3.4;
  const noseAt = L * 0.36;                       // 前轮纵向距离
  const tail = pointsFor(ac).find(p => p.id === 'tail');
  const tailDz = Math.abs(tail ? tail.dz : L / 2);
  // 前轮支柱行程约 0.25 m：低头到前轮行程用尽即限制（约 1.5°）
  const noseLimit = -(0.25 / Math.max(noseAt, 1)) * (180 / Math.PI) - 1.2;
  // 尾橇离地高度 dy（相对轮线）决定擦地角
  const tailH = tail ? tail.dy : gh * 0.45;
  const tailLimit = (Math.atan2(tailH, tailDz) * 180 / Math.PI) - 1.0;
  return { min: clamp(noseLimit, -6, 0), max: clamp(tailLimit, 6, 18) };
}

// 接触冲击判定：给接触瞬间的垂直速度与地速，返回损伤等级
// level: 'none' | 'firm' | 'hard' | 'crash'
export function impactLevel(vsMs, gsKt, isWheel, rollDeg) {
  const sink = Math.abs(vsMs);
  if (!isWheel) {
    // 非轮胎接地：只有下沉率过大才判坠毁。旧规则 gsKt > 80 也判 crash，
    // 让任何正常速度的机腹着陆必坠毁，scoring 的「未放起落架着陆 −30」
    // 永远走不到（r23 N3）；低沉率高速接地是机腹滑行，判损伤（hard）。
    if (sink > 3.0) return { level: 'crash', reason: '机体非起落架部位重撞地面' };
    return { level: 'hard', reason: gsKt > 120 ? '机腹高速滑行' : '机体擦地' };
  }
  if (sink > 6.5) return { level: 'crash', reason: `接地垂直速度过大（${sink.toFixed(1)} m/s）` };
  if (sink > 3.2) return { level: 'hard', reason: `重着陆（下降率 ${sink.toFixed(1)} m/s）` };
  if (Math.abs(rollDeg) > 35) return { level: 'crash', reason: '接地坡度过大，翼尖触地' };
  if (sink > 1.8) return { level: 'firm', reason: `接地偏重（${sink.toFixed(1)} m/s）` };
  return { level: 'none', reason: '接地' };
}
