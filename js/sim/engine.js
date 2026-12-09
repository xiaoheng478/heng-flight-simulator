// HENG FLIGHT SIMULATOR — 发动机与燃油系统
// 独立模块：管理启动/停车、转速 spool 惯性、推力输出比例、燃油消耗与低油量/停车状态。
// 物理说明：活塞发动机 spool 时间常数小（响应快），喷气发动机 spool 慢（涡扇加速惯性）。

export function createEngine(aircraft, fuelKg) {
  return {
    on: false,
    spool: 0,          // 0..1 发动机运转程度（0=完全停车，1= fully spooled）
    fuelKg,
    fuelCapKg: aircraft.fuelCapKg,
    flameout: false,   // 燃油耗尽停车
    failed: false,     // V4.0：故障模拟（发动机故障/鸟击损伤后置位，转速衰减到 0）
    lowFuelWarned: false,
    thrustScale: 1,    // V5.1：单发失效等故障的可用推力比例（1 = 全部可用）
  };
}

export function startEngine(eng) {
  if (eng.fuelKg <= 0 || eng.failed) return false;
  eng.on = true;
  eng.flameout = false;
  return true;
}

export function stopEngine(eng) {
  eng.on = false;
}

// 返回 { out01, rpmDisplay, n1Pct, burnKg } — out01 为归一化功率/推力输出（0..1，含怠速）
export function stepEngine(aircraft, eng, throttle, dt) {
  const isJet = aircraft.engineKind === 'jet';
  const idleFrac = isJet ? 0.22 : 0.24;               // 怠速输出比例
  const tau = isJet ? 3.0 : 0.8;                      // spool 时间常数（秒）
  const running = eng.on && eng.fuelKg > 0 && !eng.failed;
  if (eng.on && eng.fuelKg <= 0 && !eng.flameout) eng.flameout = true;

  const target = running ? 1 : 0;
  const rate = dt / tau * (target > eng.spool ? 1 : 1.5);
  eng.spool += (target - eng.spool) * Math.min(1, rate);
  if (!running && eng.spool < 0.001) eng.spool = 0;

  const out01 = eng.spool * (idleFrac + (1 - idleFrac) * throttle);
  // 推力比例：喷气发动机推力与 N1 非线性（怠速 N1≈22% 时推力仅约 6%），用幂律换算；
  // 活塞机 out01 即功率比例，直接使用。
  const thrust01 = (isJet ? Math.pow(out01, 1.8) : out01) * (Number.isFinite(eng.thrustScale) ? eng.thrustScale : 1);
  // 燃油消耗：与输出相关（近似幂律），怠速也有基础消耗
  const burnFrac = isJet ? Math.max(eng.spool > 0.05 ? 0.05 : 0, Math.pow(out01, 1.7)) : Math.pow(out01, 1.15);
  const burnKgPerH = running ? aircraft.fuelBurnKgPerHFull * burnFrac : 0;
  const burnKg = burnKgPerH / 3600 * dt;
  eng.fuelKg = Math.max(0, eng.fuelKg - burnKg);

  const rpmDisplay = isJet ? 0 : eng.spool * (600 + throttle * (aircraft.maxRpm - 600));
  const n1Pct = isJet ? out01 * 104 : 0; // N1 % 近似（最大推力时约 100-104%）
  // 排气温度（EGT）与燃油流量：只做量级近似，用于仪表读数（不是真实热力学模型）
  const egtC = isJet ? 480 + out01 * 400 : 620 + out01 * 780;
  const ffKgH = burnKgPerH;
  return { out01, thrust01, rpmDisplay, n1Pct, burnKg, running, egtC, ffKgH };
}

export function fuelState(eng) {
  const frac = eng.fuelCapKg > 0 ? eng.fuelKg / eng.fuelCapKg : 0;
  return { frac, low: frac < 0.15 && eng.fuelKg > 0, empty: eng.fuelKg <= 0 };
}
