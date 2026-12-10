// HENG FLIGHT SIMULATOR — 航班计划与航路导航（V4.0）
// =====================================================================
// 真实大圆航路：按出发/目的地机场经纬度计算大圆距离、初始航向，沿大圆生成
// 航路点；预计飞行时间按机型巡航真空速 + 起降 allowance 估算；燃油需求按
// 机型巡航油耗量级 + 45 分钟备份估算。所有数值由真实输入计算，不写死。
// 坐标：本地系与 fdm 一致（出发跑道入口为原点，-z 为跑道方向）；
// 世界系 x=东、z=南。本地↔世界换算与 fdm 的渲染变换互逆。
// =====================================================================

import { calculateVNAV } from './vnav.js';

const R_EARTH_KM = 6371;
const D2R = Math.PI / 180;

export function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * D2R, dLon = (lon2 - lon1) * D2R;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function initialBearingDeg(lat1, lon1, lat2, lon2) {
  const dLon = (lon2 - lon1) * D2R;
  const y = Math.sin(dLon) * Math.cos(lat2 * D2R);
  const x = Math.cos(lat1 * D2R) * Math.sin(lat2 * D2R) - Math.sin(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.cos(dLon);
  return (Math.atan2(y, x) / D2R + 360) % 360;
}

// 大圆插值：frac ∈ [0,1]
function gcInterp(lat1, lon1, lat2, lon2, frac) {
  const p1 = lat1 * D2R, l1 = lon1 * D2R, p2 = lat2 * D2R, l2 = lon2 * D2R;
  const v1 = [Math.cos(p1) * Math.cos(l1), Math.cos(p1) * Math.sin(l1), Math.sin(p1)];
  const v2 = [Math.cos(p2) * Math.cos(l2), Math.cos(p2) * Math.sin(l2), Math.sin(p2)];
  const dot = Math.min(1, Math.max(-1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const om = Math.acos(dot);
  if (om < 1e-6) return { lat: lat1, lon: lon1 };
  const so = Math.sin(om);
  const a = Math.sin((1 - frac) * om) / so, b = Math.sin(frac * om) / so;
  const x = a * v1[0] + b * v2[0], y = a * v1[1] + b * v2[1], z = a * v1[2] + b * v2[2];
  return { lat: Math.atan2(z, Math.hypot(x, y)) / D2R, lon: Math.atan2(y, x) / D2R };
}

// 世界系（东/南，米，相对出发机场）→ 出发跑道本地系（fdm 坐标）
export function worldToLocal(wx, wz, headingDeg) {
  const h = headingDeg * D2R;
  return { x: wx * Math.cos(h) + wz * Math.sin(h), z: -wx * Math.sin(h) + wz * Math.cos(h) };
}
// 本地系 → 世界系
export function localToWorld(lx, lz, headingDeg) {
  const h = headingDeg * D2R;
  return { x: lx * Math.cos(h) - lz * Math.sin(h), z: lx * Math.sin(h) + lz * Math.cos(h) };
}

// 经纬度 → 相对出发机场的世界系偏移（等距圆柱近似，数百公里内误差 <1%）
function latLonToWorld(lat, lon, refLat, refLon) {
  const dxKm = (lon - refLon) * 111.32 * Math.cos(refLat * D2R);
  const dzKm = -(lat - refLat) * 110.57;   // z 向南：纬度增大（向北）→ z 减小
  return { x: dxKm * 1000, z: dzKm * 1000 };
}

// 重心估算（%MAC）：乘客沿客舱分布近似中性，货舱以后货舱为主 → 货物使重心后移
export function cgFor(ac, pax, cargoKg) {
  const payload = Math.max(1, (ac.payloadKg || 15000));
  const shift = ((cargoKg || 0) * 0.6 - (pax || 0) * 6) / payload * 6;
  return Math.round((ac.cgBaseMac + shift) * 10) / 10;
}

const FIX_NAMES = ['LAMEN', 'DUMOL', 'KABAM', 'SEPOT', 'TULIP', 'VEGAS', 'NOMAD', 'PISTA', 'ROKET', 'SUMOU', 'TANGA', 'UBERA', 'WALIS', 'YAKOU', 'ZELDA', 'BOKSU', 'CHATO', 'DINGO', 'ELFIN', 'FUKOU'];

// 建立航班计划。depRwy/destRwy 为跑道对象；返回 plan（fdm 与 UI 共用）
export function buildPlan({ depAp, depRwy, destAp, destRwy, aircraft, cruiseAltFt, fuelKg = 0, pax = 0, cargoKg = 0 }) {
  // 未指定巡航高度时按机型取计划巡航高度：旧默认 35000 对所有机型，
  // C172 升限约 14000 ft 根本上不去（r23 N8）
  if (cruiseAltFt == null) cruiseAltFt = aircraft.planCruiseFt ?? 35000;
  const distanceKm = haversineKm(depAp.lat, depAp.lon, destAp.lat, destAp.lon);
  const bearingDeg = initialBearingDeg(depAp.lat, depAp.lon, destAp.lat, destAp.lon);
  const hdg = depRwy.headingDeg;

  // 航路点：出发点 → 每 ~70 km 一个大圆航路点 → 目的地
  const waypoints = [];
  const nFix = Math.max(0, Math.floor(distanceKm / 70));
  for (let i = 0; i <= nFix + 1; i++) {
    const frac = nFix + 1 === 0 ? 1 : i / (nFix + 1);
    const ll = gcInterp(depAp.lat, depAp.lon, destAp.lat, destAp.lon, frac);
    const w = latLonToWorld(ll.lat, ll.lon, depAp.lat, depAp.lon);
    const local = worldToLocal(w.x, w.z, hdg);
    waypoints.push({
      name: i === 0 ? depAp.icao : (i === nFix + 1 ? destAp.icao : FIX_NAMES[(i - 1) % FIX_NAMES.length]),
      lat: ll.lat, lon: ll.lon, local, cumKm: distanceKm * frac,
    });
  }
  const destW = latLonToWorld(destAp.lat, destAp.lon, depAp.lat, depAp.lon);
  const destLocal = worldToLocal(destW.x, destW.z, hdg);

  // 时间与燃油估算
  const cruiseKt = aircraft.cruiseKt || 120;
  const eteMin = Math.round(distanceKm / (cruiseKt * 1.852) * 60 + (aircraft.engineKind === 'jet' ? 25 : 12));
  const cruiseBurnH = aircraft.engineKind === 'jet'
    ? aircraft.fuelBurnKgPerHFull * 0.23
    : aircraft.fuelBurnKgPerHFull * 0.75;
  const fuelTripKg = Math.round(cruiseBurnH * (eteMin / 60) * 0.92);
  const fuelReserveKg = Math.round(cruiseBurnH * 0.75);
  const fuelNeededKg = fuelTripKg + fuelReserveKg;

  const payloadKg = pax * 84 + cargoKg;
  const towKg = aircraft.emptyKg + payloadKg + fuelKg;
  const ldwKg = towKg - fuelTripKg;
  const cgMac = cgFor(aircraft, pax, cargoKg);
  const checks = {
    towKg, ldwKg, payloadKg, cgMac,
    overMtow: towKg > aircraft.mtowKg,
    overMlw: ldwKg > (aircraft.mlwKg || aircraft.mtowKg),
    fuelShort: fuelKg < fuelNeededKg,
    cgOut: cgMac < aircraft.cgMacRange[0] || cgMac > aircraft.cgMacRange[1],
  };
  return {
    depIcao: depAp.icao, destIcao: destAp.icao,
    depAp, destAp, destRwy,
    hdg,   // 出发跑道航向：本地系方位 + hdg = 真方位（updateNav 换算用，r23 N1）
    distanceKm: Math.round(distanceKm * 10) / 10,
    bearingDeg: Math.round(bearingDeg),
    cruiseAltFt, waypoints, destLocal,
    destGroundRelM: destAp.elevM - depAp.elevM,
    eteMin, fuelTripKg, fuelReserveKg, fuelNeededKg, checks,
  };
}

// 飞行中导航状态：写入 st.nav（当前航路点、剩余距离、预计到达分钟）
export function updateNav(st) {
  const plan = st.plan;
  if (!plan) { st.nav = null; return; }
  if (st._wptIdx === undefined) st._wptIdx = 1;
  const wps = plan.waypoints;
  // 航路点切换：进入 8 km，或已越过目标点（目标落在航段方向后方）切到下一点
  while (st._wptIdx < wps.length - 1) {
    const w = wps[st._wptIdx];
    const d = Math.hypot(st.pos.x - w.local.x, st.pos.z - w.local.z);
    if (d < 8000) { st._wptIdx++; continue; }
    // 已越过判定（r23 N18）：(目标点−位置)·航段方向 < 0 表示目标已在身后；
    // 侧偏超过 8 km 时光靠半径永远切不过去，LNAV 会一直追一个错过的点
    const prev = wps[st._wptIdx - 1];
    const behind = (w.local.x - st.pos.x) * (w.local.x - prev.local.x)
      + (w.local.z - st.pos.z) * (w.local.z - prev.local.z) < 0;
    if (behind) { st._wptIdx++; continue; }
    break;
  }
  const next = wps[st._wptIdx] || wps[wps.length - 1];
  const distNextM = Math.hypot(st.pos.x - next.local.x, st.pos.z - next.local.z);
  let remainM = distNextM;
  for (let i = st._wptIdx; i < wps.length - 1; i++) {
    remainM += Math.hypot(wps[i + 1].local.x - wps[i].local.x, wps[i + 1].local.z - wps[i].local.z);
  }
  const gsKt = st.derived.gsKt || 0;
  // 地面/低速时按巡航速度估算 ETA：旧代码用 15 m/s 下限除，停机时 VHHH→RJTT 会显示 3387 分钟
  const spdMs = gsKt >= 50 ? gsKt * 0.514444 : (st.ac?.cruiseKt || 120) * 0.514444;
  // 目标航向：atan2 给出的是本地系方位（0° = 出发跑道方向），必须加回跑道
  // 航向才是真方位——AP 的 LNAV 拿它与 st.heading（绝对航向）直接比较，
  // 旧代码不换算，非 360° 跑道出发时 LNAV 恒偏一个跑道航向（r23 N1）
  const brgLocal = (Math.atan2(next.local.x - st.pos.x, -(next.local.z - st.pos.z)) / D2R + 360) % 360;
  const brgToNext = (brgLocal + (plan.hdg || 0)) % 360;
  const destDistM = Math.hypot(st.pos.x - plan.destLocal.x, st.pos.z - plan.destLocal.z);
  st.nav = {
    nextName: next.name,
    distNextKm: Math.round(distNextM / 100) / 10,
    distRemainKm: Math.round(remainM / 100) / 10,
    etaMin: Math.round(remainM / spdMs / 60),
    brgToNext: Math.round(brgToNext),
    destDistKm: Math.round(destDistM / 100) / 10,
    wptIdx: st._wptIdx, wptCount: wps.length,
  };
  updateVNAV(st, remainM, gsKt);
}

// VNAV 目标高度：目的地进近高度 3000 ft（项目约定，机场/航路数据无现成字段）
const VNAV_TARGET_ALT_FT = 3000;

// VNAV 下降剖面（V5.3）：以计划巡航高度为下降起始高度、剩余航路距离与地速
// 喂 js/sim/vnav.js 的 3° 剖面计算，结果写入 st.vnav 供 HUD 显示与 AP 导引。
// 地面/低速时地速按巡航速度估算（与 ETA 同口径），AP 导引另行要求真实地速。
function updateVNAV(st, remainM, gsKt) {
  st.vnav = null;
  const cruiseAltFt = st.plan.cruiseAltFt || 0;
  if (!(cruiseAltFt > VNAV_TARGET_ALT_FT + 500)) return;
  const spdKt = gsKt >= 50 ? gsKt : (st.ac?.cruiseKt || 120);
  let r;
  try {
    r = calculateVNAV({
      cruiseAltitudeFt: cruiseAltFt,
      targetAltitudeFt: VNAV_TARGET_ALT_FT,
      distanceToDestinationNm: remainM / 1852,
      groundSpeedKt: spdKt,
      maxDescentRateFpm: 3000,
      waypoints: [],
    });
  } catch { return; }
  const p = r.descentProfile;
  st.vnav = {
    todDistNm: p.todDistanceBeforeDestinationNm,
    distToTodNm: p.distanceToTODFromCurrentNm,
    cmdVsFpm: p.commandedVerticalSpeedFpm,
    reqRateFpm: p.requiredDescentRateFpm,
    phase: p.flightPhase,
    targetAltFt: VNAV_TARGET_ALT_FT,
    // 导引有效性：模块 feasibility.overall 含「尚未越过 TOD」的
    // enoughDistance 项，越过 TOD 后恒为 false，不能直接当下降开关；
    // 这里按「已过 TOD + 下降率可行 + 航路点约束全过」判定。
    active: p.flightPhase === 'DESCENT' &&
      r.feasibility.descentRateWithinLimit &&
      r.waypointConstraints.allPassed,
    warnings: r.warnings,
  };
}
