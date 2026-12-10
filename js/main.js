// HENG FLIGHT SIMULATOR — 主程序：界面流程 + 飞行会话 + 渲染循环
import * as THREE from '../lib/three.module.min.js';
import { AIRCRAFT, getAircraft } from './data/aircraft.js';
import { AIRPORTS, getAirport } from './data/airports.js';
import { WEATHER_PRESETS, TIME_PRESETS, getWeather, windVector } from './sim/weather.js';
import { createFlight, stepFlight, getBasis, isaDensity } from './sim/fdm.js';
import { buildPlan, localToWorld, haversineKm } from './sim/route.js';
import { createAutopilot, stepAutopilot, disconnectAutopilot, apSummary } from './sim/autopilot.js';
import { createDoor, stepDoor, requestDoor, doorLabel } from './sim/door.js';
import { takeoffRollM, landingRollM, runwayCheck, vrKtAtWeight } from './sim/perf.js';
import { startEngine, stopEngine } from './sim/engine.js';
import { scoreFlight } from './sim/scoring.js';
import { createWorld } from './scene/world.js';
import { buildAircraftModel, animateAircraft } from './scene/model.js';
import { buildCockpit } from './scene/cockpit.js';
import { drawInstruments } from './ui/instruments.js';
import { InputController, bindStick, bindThrottle, bindHold, installInputSafety } from './input.js';
import { loadRecords, saveRecord, deleteRecord, clearRecords, buildRecord } from './records.js';
import { loadSettings, saveSettings, qualityParams } from './settings.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const settings = loadSettings();
// URL 参数：?theme=light 真正生效（浅色菜单/面板；飞行内部 HUD 保持深色以保证仪表可读）
const URL_PARAMS = new URLSearchParams(location.search);
if (URL_PARAMS.get('theme') === 'light') document.body.classList.add('theme-light');
const cfg = {
  aircraftId: 'c172', airportId: 'zggg', runwayIdx: 0,
  weatherId: 'clear', timeId: 'day', windDirDeg: 23, fuelFrac: 0.6,
  destId: '', cruiseAltFt: 35000, pax: 120, cargoKg: 1500,   // V4.0 航班模式
  startPhase: 'parked', failType: 'none', failLevel: 'none',  // V5.1 起始阶段 / 故障
};

let screen = 'menu';
function show(id) {
  for (const s of ['menu', 'panel-custom', 'panel-airports', 'panel-hangar', 'panel-settings', 'panel-records', 'panel-help', 'flight', 'results'])
    $(s).classList.toggle('hidden', s !== id);
  screen = id;
  if (id === 'panel-hangar') startHangarPreview(); else stopHangarPreview();
  if (id === 'panel-records') renderRecords();
  if (id === 'panel-airports') renderAirports();
  window.scrollTo(0, 0);
  const el = $(id); if (el) el.scrollTop = 0;
}

// ---------------- 选择面板 ----------------
function cardRow(el, items, isSel, onPick) {
  el.innerHTML = '';
  items.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = 'card' + (isSel(i) ? ' sel' : '');
    d.innerHTML = `<div class="t">${it.t}</div><div class="s">${it.s}</div>`;
    d.onclick = () => onPick(i);
    el.appendChild(d);
  });
}
function renderCustom() {
  cardRow($('selAircraft'), AIRCRAFT.map(a => ({
    t: `${a.name}`,
    s: `${a.type}<br>巡航 ${a.cruiseKt} kt TAS · 最大使用 ${a.vneKt} kt IAS · 失速 ${a.stallFlapsKt} kt（襟翼）`,
  })), i => AIRCRAFT[i].id === cfg.aircraftId, i => { cfg.aircraftId = AIRCRAFT[i].id; renderCustom(); });

  cardRow($('selAirport'), AIRPORTS.map(a => ({
    t: `${a.name} · ${a.icao}`,
    s: `海拔 ${a.elevM} m · ${a.runways.length} 条跑道 · 简化机场模型（真实跑道数据）`,
  })), i => AIRPORTS[i].id === cfg.airportId, i => {
    cfg.airportId = AIRPORTS[i].id; cfg.runwayIdx = 0;
    cfg.windDirDeg = getAirport(cfg.airportId).runways[0].headingDeg;
    $('windDir').value = cfg.windDirDeg;
    renderCustom();
  });

  const ap = getAirport(cfg.airportId);
  cardRow($('selRunway'), ap.runways.map(r => ({
    t: `跑道 ${r.id}`,
    s: `航向 ${r.headingDeg}° · 长 ${r.lengthM} m · 宽 ${r.widthM} m · ${r.surface}`,
  })), i => i === cfg.runwayIdx, i => {
    cfg.runwayIdx = i; cfg.windDirDeg = ap.runways[i].headingDeg;
    $('windDir').value = cfg.windDirDeg; renderCustom();
  });

  cardRow($('selWeather'), WEATHER_PRESETS.map(w => ({
    t: w.name, s: `风 ${w.windKt} kt${w.gustKt ? ` · 阵风 ${w.gustKt} kt` : ''} · 能见度 ${w.visKm} km`,
  })), i => WEATHER_PRESETS[i].id === cfg.weatherId, i => { cfg.weatherId = WEATHER_PRESETS[i].id; renderCustom(); });

  cardRow($('selTime'), TIME_PRESETS.map(t => ({ t: t.name, s: '' })),
    i => TIME_PRESETS[i].id === cfg.timeId, i => { cfg.timeId = TIME_PRESETS[i].id; renderCustom(); });

  // V4.0：目的地与巡航高度（航班模式）
  const destItems = [{ t: '无目的地', s: '本场起降训练' },
    ...AIRPORTS.filter(a => a.id !== cfg.airportId).map(a => ({
      t: `${a.name} · ${a.icao}`, s: `距出发地 ${Math.round(haversineKm(ap.lat, ap.lon, a.lat, a.lon))} km`,
    }))];
  cardRow($('selDest'), destItems,
    i => (i === 0 ? cfg.destId === '' : AIRPORTS.filter(a => a.id !== cfg.airportId)[i - 1].id === cfg.destId),
    i => {
      cfg.destId = i === 0 ? '' : AIRPORTS.filter(a => a.id !== cfg.airportId)[i - 1].id;
      renderCustom();
    });
  const cruiseOpts = getAircraft(cfg.aircraftId).engineKind === 'jet' ? [39000, 35000, 31000, 27000] : [11000, 8500, 6500];
  if (!cruiseOpts.includes(cfg.cruiseAltFt)) cfg.cruiseAltFt = cruiseOpts[0];
  cardRow($('selCruise'), cruiseOpts.map(f => ({ t: `${f.toLocaleString()} ft`, s: `约 ${Math.round(f * 0.3048)} m` })),
    i => cruiseOpts[i] === cfg.cruiseAltFt, i => { cfg.cruiseAltFt = cruiseOpts[i]; renderCustom(); });

  // V5.1：起始阶段（任务书第六条）——开始前就能选从停机位到降落的任意阶段
  const PHASE_OPTS = [
    ['parked', '停机位'], ['taxi', '滑行'], ['takeoff', '起飞滑跑'], ['climb', '初始爬升'],
    ['cruise', '巡航'], ['descent', '下降'], ['approach', '进近'], ['final', '最终进近'], ['landing', '降落'],
  ];
  cardRow($('selPhase'), PHASE_OPTS.map(([id, n]) => ({
    t: n,
    s: id === 'landing' ? '直接进入五边着陆' : id === 'parked' ? '发动机冷车、舱门关闭' : '',
  })), i => PHASE_OPTS[i][0] === cfg.startPhase, i => { cfg.startPhase = PHASE_OPTS[i][0]; renderCustom(); });

  // V5.1：故障设置（任务书第七条：从开始页选，飞行中不再靠临时按钮）
  const FAIL_OPTS = [
    ['none', '无故障'], ['engine', '发动机故障'], ['single', '单发失效'], ['hyd', '液压故障'],
    ['elec', '电气故障'], ['gear', '起落架故障'], ['flap', '襟翼故障'], ['nav', '导航故障'],
    ['instr', '仪表故障'], ['press', '失压'], ['smoke', '烟雾/火警'],
  ];
  cardRow($('selFail'), FAIL_OPTS.map(([id, n]) => ({
    t: n,
    s: id === 'none' ? '' : ['engine', 'single', 'hyd'].includes(id) ? '真实影响推力/舵面' : '影响对应系统或触发警告',
  })), i => FAIL_OPTS[i][0] === cfg.failType, i => { cfg.failType = FAIL_OPTS[i][0]; renderCustom(); });
  const FAIL_LV = [['none', '无'], ['light', '轻度'], ['medium', '中度'], ['severe', '严重'], ['random', '随机']];
  cardRow($('selFailLv'), FAIL_LV.map(([id, n]) => ({ t: n, s: '' })),
    i => FAIL_LV[i][0] === cfg.failLevel, i => { cfg.failLevel = FAIL_LV[i][0]; renderCustom(); });

  $('windDirVal').textContent = `${cfg.windDirDeg}°`;
  const ac = getAircraft(cfg.aircraftId);
  $('customSpec').innerHTML = specTable(ac) + perfRowsHtml(ac, getAirport(cfg.airportId), getAirport(cfg.airportId).runways[cfg.runwayIdx]);
  $('fuelVal').textContent = `${Math.round(cfg.fuelFrac * 100)}%（约 ${Math.round(ac.fuelCapKg * cfg.fuelFrac)} kg）`;
  // 载荷滑块范围随机型
  $('paxRange').max = ac.maxPax || 180;
  if (cfg.pax > (ac.maxPax || 180)) cfg.pax = ac.maxPax || 180;
  $('paxRange').value = cfg.pax;
  $('cargoRange').max = ac.id === 'c172' ? 200 : 8000;
  if (cfg.cargoKg > +$('cargoRange').max) cfg.cargoKg = +$('cargoRange').max;
  $('cargoRange').value = cfg.cargoKg;
  $('paxVal').textContent = `${cfg.pax} 人（约 ${cfg.pax * 84} kg）`;
  $('cargoVal').textContent = `${cfg.cargoKg} kg`;
  updatePlanSummary();
}

// V4.0：航班计划摘要（距离/时间/燃油/重量与重心检查，全部实时计算）
function currentPlan() {
  if (!cfg.destId || cfg.destId === cfg.airportId) return null;
  const ac = getAircraft(cfg.aircraftId);
  const dep = getAirport(cfg.airportId);
  const dest = getAirport(cfg.destId);
  return buildPlan({
    depAp: dep, depRwy: dep.runways[cfg.runwayIdx], destAp: dest, destRwy: dest.runways[0],
    aircraft: ac, cruiseAltFt: cfg.cruiseAltFt,
    fuelKg: Math.round(ac.fuelCapKg * cfg.fuelFrac), pax: cfg.pax, cargoKg: cfg.cargoKg,
  });
}
function updatePlanSummary() {
  const el = $('planSummary');
  if (!el) return;
  const plan = currentPlan();
  if (!plan) { el.innerHTML = '<p class="note">本场飞行模式：选择目的地机场即可生成完整航班计划（航路、燃油、重量检查）。</p>'; return; }
  const c = plan.checks;
  const warn = [];
  if (c.overMtow) warn.push(`⚠ 起飞重量 ${c.towKg.toLocaleString()} kg 超过最大起飞重量`);
  if (c.overMlw) warn.push(`⚠ 预计着陆重量 ${c.ldwKg.toLocaleString()} kg 超过最大着陆重量`);
  if (c.fuelShort) warn.push(`⚠ 燃油不足：需要约 ${plan.fuelNeededKg.toLocaleString()} kg（含备份）`);
  if (c.cgOut) warn.push(`⚠ 重心 ${c.cgMac}%MAC 超出包线`);
  el.innerHTML = `<h4>航班计划 ${plan.depIcao} → ${plan.destIcao}</h4>
    <div class="spec-grid">
      <span>大圆距离</span><b>${plan.distanceKm} km</b>
      <span>初始航向</span><b>${plan.bearingDeg}°</b>
      <span>预计飞行时间</span><b>${plan.eteMin} 分钟</b>
      <span>航段耗油（估算）</span><b>${plan.fuelTripKg.toLocaleString()} kg</b>
      <span>所需燃油（含 45 分钟备份）</span><b>${plan.fuelNeededKg.toLocaleString()} kg</b>
      <span>起飞重量 / 重心</span><b>${c.towKg.toLocaleString()} kg / ${c.cgMac}%MAC</b>
    </div>
    ${warn.length ? `<p class="note" style="color:#e0653a">${warn.join('<br>')}</p>` : '<p class="note" style="color:#3a7d44">✓ 重量、燃油与重心检查通过</p>'}`;
}
$('paxRange').addEventListener('input', (e) => { cfg.pax = +e.target.value; $('paxVal').textContent = `${cfg.pax} 人（约 ${cfg.pax * 84} kg）`; updatePlanSummary(); });
$('cargoRange').addEventListener('input', (e) => { cfg.cargoKg = +e.target.value; $('cargoVal').textContent = `${cfg.cargoKg} kg`; updatePlanSummary(); });
$('windDir').addEventListener('input', (e) => { cfg.windDirDeg = +e.target.value; $('windDirVal').textContent = `${cfg.windDirDeg}°`; });
$('fuelFrac').addEventListener('input', (e) => {
  cfg.fuelFrac = +e.target.value / 100;
  const ac = getAircraft(cfg.aircraftId);
  $('fuelVal').textContent = `${e.target.value}%（约 ${Math.round(ac.fuelCapKg * cfg.fuelFrac)} kg）`;
});

// 沿跑道方向的风分量（正 = 逆风）。用于起飞/着陆滑跑距离与跑道余量估算。
function windAlongRwy(ap, rwy, windDirDeg) {
  const wx = getWeather(cfg.weatherId);
  const wv = windVector(wx, windDirDeg, 0);
  const rh = rwy.headingDeg * Math.PI / 180;
  const fwd = { x: Math.sin(rh), z: -Math.cos(rh) };
  return { ms: -(wv.x * fwd.x + wv.z * fwd.z), speedMs: wv.speedMs, fromDeg: wv.fromDeg };
}

// 当前选择（机型/机场/跑道/油量/天气）下的起飞性能估算与跑道余量
function perfOf(ac = getAircraft(cfg.aircraftId), ap = getAirport(cfg.airportId), rwy = ap.runways[cfg.runwayIdx]) {
  const fuelKg = Math.round(ac.fuelCapKg * cfg.fuelFrac);
  const weightKg = ac.emptyKg + (ac.payloadKg || 0) + fuelKg;
  const rho = isaDensity(ap.elevM);
  const wind = windAlongRwy(ap, rwy, cfg.windDirDeg);
  const vr = vrKtAtWeight(ac, weightKg);
  const toDist = takeoffRollM({ ac, weightKg, rho, headwindMs: wind.ms, vrKt: vr });
  const available = rwy.lengthM - (rwy.startOffsetM || 0);
  const chk = runwayCheck({ needM: toDist, availableM: available });
  const ldgDist = landingRollM({ ac, touchdownKt: ac.vrefKt, tailwindMs: Math.max(0, -wind.ms) });
  return { fuelKg, weightKg, rho, wind, vr, toDist, available, chk, ldgDist };
}

function perfRowsHtml(ac, ap, rwy) {
  const p = perfOf(ac, ap, rwy);
  const row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
  const windTxt = `${Math.abs(p.wind.ms * 1.9438).toFixed(0)} kt ${p.wind.ms >= 0 ? '逆风' : '顺风'}`;
  return row('起飞重量（含油）', `${Math.round(p.weightKg).toLocaleString()} kg`) +
    row('当前抬轮速度 VR', `${Math.round(p.vr)} kt`) +
    row('起飞滑跑估算', `约 ${Math.round(p.toDist)} m（${windTxt}）`) +
    row('跑道可用长度', `${Math.round(p.available)} m · ${p.chk.ok ? (p.chk.tight ? '偏紧' : '充足') : '不足'}`) +
    row('着陆滑跑估算', `约 ${Math.round(p.ldgDist)} m（Vref ${ac.vrefKt} kt）`);
}

// 襟翼档位的显示文案：空客是 CONF 1/2/3/FULL 档位，波音/塞斯纳是角度
function flapLabel(ac, v) {
  if (!ac) return String(Math.round(v));
  if (ac.flapMode === 'conf') {
    const steps = ac.flapSteps;
    const i = steps.indexOf(v);
    return i <= 0 ? '0' : (i === steps.length - 1 ? 'FULL' : 'CONF ' + i);
  }
  return Math.round(v) + '°';
}

// ---------------- 飞机参数表（飞机库 / 自定义飞行共用） ----------------
function specTable(ac) {
  const row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
  const thrust = ac.engineKind === 'jet'
    ? `${(ac.maxThrustN / 1000).toFixed(1)} kN（每台 ${(ac.maxThrustN / 2000).toFixed(1)} kN）`
    : `${ac.powerHp} hp（${ac.maxRpm} RPM）`;
  return row('机型', ac.name) + row('类型', ac.type) + row('发动机型号', ac.engine) +
    row('最大起飞重量 MTOW', ac.mtowKg.toLocaleString() + ' kg') +
    row('空机重量 OEW', ac.emptyKg.toLocaleString() + ' kg') +
    row('燃油容量', `${ac.fuelCapL.toLocaleString()} L · 约 ${ac.fuelCapKg.toLocaleString()} kg`) +
    row(ac.engineKind === 'jet' ? '最大推力' : '功率', thrust) +
    row('失速速度（干净 / 全襟翼）', `${ac.stallCleanKt} / ${ac.stallFlapsKt} kt`) +
    row('起飞抬轮速度 VR（MTOW）', (ac.vrKt || ac.rotateKt) + ' kt' +
      (ac.v1Kt ? ` · V1 ${ac.v1Kt} / V2 ${ac.v2Kt} kt` : '')) +
    row('起飞滑跑距离（MTOW）', `约 ${ac.takeoffRollM} m`) +
    row('着陆滑跑距离（参考）', `约 ${ac.landingRollM || '—'} m`) +
    row('海平面爬升率', `约 ${ac.climbFpm} ft/min`) +
    row('襟翼配置', ac.flapMode === 'conf' ? ac.flapSteps.map((v, i) => (i === 0 ? '0' : i === ac.flapSteps.length - 1 ? 'FULL' : 'CONF ' + i)).join(' / ') : ac.flapSteps.map(v => v + '°').join(' / ')) +
    row('结构过载限制', `±${ac.loadLimit || 2.5} g`) +
    row('典型载荷（燃油外）', (ac.payloadKg || 0).toLocaleString() + ' kg') +
    row('巡航速度', ac.cruiseNote || (ac.cruiseKt + ' kt')) +
    row(`最大使用速度（${ac.engineKind === 'jet' ? 'VMO' : 'VNE'}，表速 IAS）`, ac.vneKt + ' kt') +
    row('翼展 / 机长 / 翼面积', `${ac.wingSpanM} m / ${ac.lengthM} m / ${ac.wingAreaM2} m²`) +
    row('模型精度', ac.modelNote) +
    `<p class="note">${ac.sourceText}</p>`;
}

// ---------------- 飞机库预览 ----------------
let hangar = null;
function startHangarPreview() {
  const cv = $('hangarCanvas');
  if (!hangar) {
    let renderer = null;
    try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); } catch (e) { renderer = null; }
    if (!renderer) {
      previewOff();
      renderHangarList();     // 关键：即使没有 3D，机型切换栏与参数表也要正常显示
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(640, 360, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xbfd9ee, 0x33402e, 1.1));
    const dl = new THREE.DirectionalLight(0xffffff, 2.2);
    dl.position.set(8, 14, 6); scene.add(dl);
    const cam = new THREE.PerspectiveCamera(42, 640 / 360, 0.1, 500);
    hangar = { renderer, scene, cam, group: null, rotY: 0.6, rotX: 0.25, raf: 0, acId: null };
    previewOn();
    let drag = null;
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      hangar.rotY += (e.clientX - drag.x) * 0.012;
      hangar.rotX = Math.max(-0.2, Math.min(1.0, hangar.rotX + (e.clientY - drag.y) * 0.008));
      drag = { x: e.clientX, y: e.clientY };
    });
    cv.addEventListener('pointerup', () => { drag = null; });
  }
  renderHangarList();
  const loop = () => {
    if (screen !== 'panel-hangar') return;
    hangar.raf = requestAnimationFrame(loop);
    if (hangar.group) {
      hangar.group.rotation.set(0, 0, 0);
      hangar.group.rotateY(hangar.rotY);
      hangar.group.rotateX(hangar.rotX * 0.4);
      const ac = getAircraft(hangar.acId || cfg.aircraftId);
      const dist = ac.lengthM * 1.9 + 6;
      hangar.cam.position.set(0, ac.lengthM * 0.32, dist);
      hangar.cam.lookAt(0, 0, 0);
    }
    hangar.renderer.render(hangar.scene, hangar.cam);
  };
  loop();
}
function stopHangarPreview() { if (hangar) cancelAnimationFrame(hangar.raf); }
function previewOff() {
  $('hangarCanvas').style.display = 'none';
  $('previewTip').classList.add('hidden');
  $('previewNote').classList.remove('hidden');
}
function previewOn() {
  $('hangarCanvas').style.display = '';
  $('previewTip').classList.remove('hidden');
  $('previewNote').classList.add('hidden');
}
function renderHangarList() {
  const curId = (hangar && hangar.acId) || cfg.aircraftId;
  cardRow($('hangarList'), AIRCRAFT.map(a => ({ t: a.name, s: a.type })),
    i => AIRCRAFT[i].id === curId,
    i => {
      cfg.aircraftId = AIRCRAFT[i].id;
      if (hangar) hangar.acId = AIRCRAFT[i].id;
      renderHangarList();
    });
  const ac = getAircraft(curId);
  if (hangar) {
    if (hangar.group) {
      hangar.scene.remove(hangar.group);
      hangar.group.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(mm => { if (mm.map) mm.map.dispose(); mm.dispose(); });
      });
    }
    const built = buildAircraftModel(ac);
    hangar.group = built.group;
    hangar.group.position.y = -built.group.userData.gearHeight * 0.4;
    hangar.scene.add(hangar.group);
  }
  $('hangarSpecs').innerHTML = specTable(ac);
}

// ---------------- 机场选择页 ----------------
const TERRAIN_TEXT = { inland: '内陆平原', coastal: '海岸（跑道南侧为海面）', 'coastal-west': '海岸（跑道西侧为海面）' };
function renderAirports() {
  cardRow($('airportList'), AIRPORTS.map(a => ({
    t: `${a.name} · ${a.icao}`,
    s: `海拔 ${a.elevM} m · ${a.runways.length} 条跑道`,
  })), i => AIRPORTS[i].id === cfg.airportId, i => {
    cfg.airportId = AIRPORTS[i].id; cfg.runwayIdx = 0; renderAirports();
  });
  const ap = getAirport(cfg.airportId);
  if (cfg.runwayIdx >= ap.runways.length) cfg.runwayIdx = 0;
  const cells = [
    ['经纬度', `${Math.abs(ap.lat).toFixed(4)}°${ap.lat >= 0 ? 'N' : 'S'} / ${Math.abs(ap.lon).toFixed(4)}°${ap.lon >= 0 ? 'E' : 'W'}`],
    ['海拔高度', `${ap.elevM} m · ${Math.round(ap.elevM * 3.28084)} ft`],
    ['跑道数量', `${ap.runways.length} 条`],
    ['地形', TERRAIN_TEXT[ap.terrain] || ap.terrain],
    ['场景精度', '简化机场模型（跑道数据为真实值）'],
    ['ICAO', ap.icao],
  ].map(([k, v]) => `<div class="cell"><span>${k}</span><b>${v}</b></div>`).join('');
  const rows = ap.runways.map((r, i) => `
    <tr data-rwy="${i}" class="${i === cfg.runwayIdx ? 'sel-row' : ''}">
      <td>${r.id}</td><td>${r.headingDeg}°</td><td>${r.lengthM} m</td>
      <td>${r.widthM} m</td><td>${r.surface}</td><td>入口内 ${r.startOffsetM || 70} m</td>
    </tr>`).join('');
  $('airportDetail').innerHTML = `
    <h3>${ap.name}（${ap.icao}）</h3>
    <div class="apt-meta">${cells}</div>
    <h3>跑道数据（点击一行切换起飞跑道）</h3>
    <table class="rwy-table">
      <thead><tr><th>跑道</th><th>方向</th><th>长度</th><th>宽度</th><th>表面</th><th>起飞位置</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="note">当前选择：跑道 ${ap.runways[cfg.runwayIdx].id} · 航向 ${ap.runways[cfg.runwayIdx].headingDeg}° · 起飞点在跑道入口内 ${ap.runways[cfg.runwayIdx].startOffsetM || 70} m</p>`;
  $('airportDetail').querySelectorAll('tr[data-rwy]').forEach(tr => {
    tr.onclick = () => { cfg.runwayIdx = +tr.dataset.rwy; renderAirports(); };
  });
}

// ---------------- 设置 ----------------
function renderSettings() {
  document.querySelectorAll('#selQuality .chip').forEach(ch => {
    ch.classList.toggle('sel', ch.dataset.q === settings.quality);
    ch.onclick = () => { settings.quality = ch.dataset.q; saveSettings(settings); renderSettings(); };
  });
  $('sens').value = Math.round(settings.sensitivity * 100);
  $('sensVal').textContent = settings.sensitivity.toFixed(2) + '×';
  document.querySelectorAll('#selAssist .chip').forEach(ch => {
    ch.classList.toggle('sel', +ch.dataset.a === settings.assist);
    ch.onclick = () => { settings.assist = +ch.dataset.a; saveSettings(settings); renderSettings(); if (flight) flight.st.assist = settings.assist; };
  });
  $('chkGauges').checked = settings.showGauges;
  $('chkSound').checked = !!settings.sound;
  $('chkAlerts').checked = !!settings.alerts;
  document.querySelectorAll('#selUnits .chip').forEach(ch => {
    ch.classList.toggle('sel', ch.dataset.u === settings.units);
    ch.onclick = () => {
      settings.units = ch.dataset.u; saveSettings(settings); renderSettings();
    };
  });
}

$('sens').addEventListener('input', (e) => {
  settings.sensitivity = +e.target.value / 100;
  $('sensVal').textContent = settings.sensitivity.toFixed(2) + '×';
  saveSettings(settings);
  input.sensitivity = settings.sensitivity;
});
$('chkGauges').addEventListener('change', (e) => { settings.showGauges = e.target.checked; saveSettings(settings); });
$('chkSound').addEventListener('change', (e) => {
  settings.sound = e.target.checked; saveSettings(settings);
  audio.set({ sound: settings.sound, volume: settings.volume });
});
$('chkAlerts').addEventListener('change', (e) => {
  settings.alerts = e.target.checked; saveSettings(settings);
  audio.set({ alert: settings.alerts });
});

// ---------------- 飞行记录 ----------------
function renderRecords() {
  const list = loadRecords();
  const el = $('recordList'), det = $('recordDetail');
  det.classList.add('hidden'); el.classList.remove('hidden');
  if (!list.length) { el.innerHTML = '<div class="empty-tip">暂无飞行记录，去飞一次吧。</div>'; return; }
  el.innerHTML = '';
  list.forEach(r => {
    const d = document.createElement('div');
    d.className = 'rec-item';
    d.innerHTML = `<span class="score">${r.crashed ? '坠毁' : r.score + ' 分'}</span>
      <div class="t">${r.aircraftName} · ${r.icao} 跑道 ${r.runwayId}</div>
      <div class="s">${(r.endAt || '').slice(0, 16).replace('T', ' ')} · 时长 ${Math.floor(r.durationSec / 60)}分${r.durationSec % 60}秒 · 距离 ${r.distanceKm} km · ${r.success ? '着陆成功' : (r.crashed ? '坠毁' : '未完成')}</div>`;
    d.onclick = () => {
      el.classList.add('hidden'); det.classList.remove('hidden');
      const row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
      det.innerHTML = `<div class="spec-table">
        ${row('飞机', r.aircraftName)}${row('机场', r.airportName + ' ' + r.icao)}${row('跑道', r.runwayId)}
        ${row('飞行时长', Math.floor(r.durationSec / 60) + '分' + (r.durationSec % 60) + '秒')}
        ${row('飞行距离', r.distanceKm + ' km')}${row('最大高度', r.maxAltM + ' m')}${row('最大速度', r.maxSpeedKt + ' kt')}
        ${row('剩余燃油', r.fuelRemainKg + ' kg')}
        ${r.touchdown ? row('接地速度', r.touchdown.speedKt + ' kt') + row('接地下降率', r.touchdown.sinkMs + ' m/s') + row('中心线偏差', r.touchdown.latDevM + ' m') : ''}
        ${row('结果', r.crashed ? '坠毁：' + r.crashReason : (r.success ? '着陆成功' : '未完成'))}
        ${row('评分', r.score + ' 分（' + r.grade + '）')}
        </div>
        <p class="note">事件：${(r.events || []).join('、') || '无'}</p>
        <div class="row-btns"><button class="btn" id="recBack">返回列表</button><button class="btn danger" id="recDel">删除此记录</button></div>`;
      $('recBack').onclick = renderRecords;
      $('recDel').onclick = () => { deleteRecord(r.id); renderRecords(); };
    };
    el.appendChild(d);
  });
}

// ---------------- 帮助 ----------------
const HELP_HTML = `
<h4>飞行流程</h4>
<p>① 在地面点「启动发动机」→ ② 点一下「刹车」按钮松开驻车刹车（再按住是刹车）→ ③ 推油门滑行、对正跑道 → ④ 达到抬轮速度（C172 约 55 kt / 737 约 150 kt）拉杆起飞 → ⑤ 爬升、转弯、巡航 → ⑥ 下降进近：放襟翼、放起落架、对准跑道 → ⑦ 低空拉平、收油门、接地、刹车停稳 → ⑧ 点「结束飞行并结算」。</p>
<h4>触控（安卓）</h4>
<table>
<tr><td>左侧摇杆</td><td>上下=俯仰（向下拉=抬头），左右=横滚；松手回中</td></tr>
<tr><td>◀ 舵 / 舵 ▶</td><td>按住使用方向舵（地面滑行转向、空中协调转弯）</td></tr>
<tr><td>油门滑块</td><td>上下拖动，松手保持</td></tr>
<tr><td>襟翼</td><td>点按逐级放下/收起</td></tr>
<tr><td>起落架</td><td>点按收放（C172 为固定起落架）；地面有 WOW 安全锁，离地后才能收起</td></tr>
<tr><td>刹车</td><td>点一下切换驻车刹车；按住为轮刹</td></tr>
<tr><td>视角</td><td>驾驶舱 / 追踪 / 自由观察循环切换；自由视角拖动画面旋转、双指缩放</td></tr>
</table>
<h4>键盘（桌面）</h4>
<table>
<tr><td>W / S</td><td>推杆低头 / 拉杆抬头</td></tr>
<tr><td>A / D</td><td>左 / 右横滚</td></tr>
<tr><td>Q / E</td><td>方向舵左 / 右</td></tr>
<tr><td>Shift / Ctrl</td><td>油门加 / 减</td></tr>
<tr><td>F / G / B</td><td>襟翼 / 起落架 / 刹车</td></tr>
<tr><td>V / Enter / P</td><td>切换视角 / 发动机启动停车 / 暂停</td></tr>
<tr><td>F3</td><td>调试数据面板（俯仰/横滚/偏航输入、航向、坡度、偏航角速度、dt、FPS、风、辅助等级）</td></tr>
</table>
<h4>横屏与后台</h4>
<p>竖屏进入飞行会先显示 <b>ROTATE YOUR DEVICE</b> 引导：点「开始飞行（横屏）」会尝试进入全屏并锁定横屏；若浏览器拒绝锁定，仍可用竖屏专用排版继续（画面不会被挤压）。切到后台或窗口失焦时会自动暂停并清空所有操纵输入，回来后不会带着残留舵量继续飞。</p>
<h4>飞行要点</h4>
<p>速度不足或迎角过大会失速：听到失速警告请推杆减小迎角、加油门改出。着陆前务必放下起落架（737），接地下降率超过 3.2 m/s 会造成损伤、超过 6.5 m/s 坠毁。拉平后要收油门，否则地面效应会让飞机浮着不落地。风会影响地速与着陆漂移，侧风时用方向舵修正。</p>
<h4>评分规则（公开）</h4>
<p>满分 100：接地下降率 ≤1.0 m/s 不扣，越大扣越多（&gt;3.2 扣 40）；中心线偏差 ≤5 m 不扣，偏出跑道扣 25；接地速度偏离参考值 &gt;10 kt 起扣；每次失速扣 5；超速扣 10；未放起落架着陆扣 30；坠毁 0 分。完整规则见项目 README。</p>
<h4>物理模型说明</h4>
<p>本作使用自研 JavaScript 飞行动力学：升力/阻力由气动极曲线实时计算（含失速、地面效应、襟翼与起落架增阻），推力随发动机转速与空气密度变化，燃油随油门消耗，风真实进入地速计算。JSBSim 无官方浏览器版本，故未采用（详见项目 REVIEW.md）。飞机与机场数据为公开真实数据；3D 模型与机场建筑为程序化简化模型。</p>`;
$('helpText').innerHTML = HELP_HTML;
$('pauseHelpText').innerHTML = HELP_HTML;

// ---------------- 导航 ----------------
$('btnQuick').onclick = () => startFlight();
$('btnCustom').onclick = () => { renderCustom(); show('panel-custom'); };
$('btnAirports').onclick = () => show('panel-airports');
$('btnFlyThisAirport').onclick = () => startFlight();
$('btnHangar').onclick = () => { if (hangar) hangar.acId = cfg.aircraftId; show('panel-hangar'); };
$('btnRecords').onclick = () => show('panel-records');
$('btnClearRecords').onclick = () => {
  if (!confirm('确定清空全部飞行记录？此操作不可恢复。')) return;
  clearRecords();
  renderRecords();
};
$('btnSettings').onclick = () => { renderSettings(); show('panel-settings'); };
$('btnHelp').onclick = () => show('panel-help');
$('btnStartCustom').onclick = () => startFlight();
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => show('menu'));

// 程序化环境贴图：天空渐变 + 地面色 → PMREM，给飞机 PBR 材质提供反射（金属/玻璃）
function applyEnvironment(scene) {
  try {
    if (renderer && 'outputColorSpace' in renderer) {
      const cv = document.createElement('canvas');
      cv.width = 256; cv.height = 128;
      const g2 = cv.getContext('2d');
      const top = scene.background && scene.background.isColor ? scene.background : null;
      const skyHex = '#' + (top ? top.getHexString() : '87b5d9');
      const grd = g2.createLinearGradient(0, 0, 0, 128);
      grd.addColorStop(0, '#0d2340'); grd.addColorStop(0.42, skyHex);
      grd.addColorStop(0.52, '#cfd8dc'); grd.addColorStop(1, '#3d4b35');
      g2.fillStyle = grd; g2.fillRect(0, 0, 256, 128);
      const tex = new THREE.CanvasTexture(cv);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromEquirectangular(tex).texture;
      scene.environmentIntensity = 0.55;
      tex.dispose(); pm.dispose();
    }
  } catch (e) { console.warn('env map failed', e); }
}

// ---------------- 飞行会话 ----------------
let flight = null;
let renderer = null;
// 依次尝试多组 WebGL 参数（软件渲染/旧 WebView 常常只接受其中某一组），全失败才降级 2D
function createWebGL() {
  const opts = [
    { antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true },
    { antialias: false, powerPreference: 'default', logarithmicDepthBuffer: true },
    { antialias: false, powerPreference: 'low-power', alpha: false, depth: true, stencil: false, logarithmicDepthBuffer: true },
    { antialias: false, alpha: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false, logarithmicDepthBuffer: true },
  ];
  for (let i = 0; i < opts.length; i++) {
    if (i > 0) {
      // 上一次失败可能把画布上下文污染了，换一块新画布再试
      const oldCv = $('gl');
      if (oldCv) { const cv = oldCv.cloneNode(false); oldCv.replaceWith(cv); }
    }
    try {
      const r = new THREE.WebGLRenderer({ canvas: $('gl'), ...opts[i] });
      if (r && r.getContext && r.getContext()) return r;
      if (r && r.dispose) r.dispose();
    } catch (e) { /* 试下一组 */ }
  }
  return null;
}
let ctx2d = null;          // 2D 后备渲染上下文（浏览器禁用 WebGL 时使用）
let camMode2D = 0;

function initRender2D() {
  try {
    const cv = $('gl');
    ctx2d = cv.getContext('2d', { alpha: false });
    if (!ctx2d) return false;
    cv.width = STAGE_W; cv.height = STAGE_H;
    return true;
  } catch (e) { ctx2d = null; return false; }
}

// ---- 2D 简化视图：透视投影跑道 + 姿态随动地平线，数据全部来自真实 FDM ----
const N = (v, dflt = 0) => (Number.isFinite(v) ? v : dflt);
function draw2D(st, d, dt) {
  const cv = $('gl');
  const ctx = ctx2d, W = cv.width, H = cv.height;
  if (!ctx) return;
  const wx = st.wx || { id: 'clear', rain: 0 };
  const timeId = (flight && flight.timeId) || 'day';
  const night = timeId === 'night', dusk = timeId === 'dusk';
  const overcast = wx.id === 'overcast' || wx.id === 'rain';
  const gsMs = finite(d.gsKt) * 0.5144;
  if (flight) flight.gndScroll = (flight.gndScroll || 0) + gsMs * finite(dt, 0.016);
  const pitch = finite(d.pitch), roll = finite(d.roll), altFt = finite(d.altFt);
  const K = H / 62;                                  // 每度俯仰 ≈ 高度的 1.6%
  const cy = H * 0.42;

  // ---- 天空：随所选时间与天气变化（夜晚近黑、黄昏暖橙、阴雨天压暗） ----
  let skyTop, skyMid, skyLow;
  if (night) { skyTop = '#03060d'; skyMid = '#081120'; skyLow = '#152238'; }
  else if (dusk) { skyTop = '#1d2f55'; skyMid = '#b9603a'; skyLow = '#efaa63'; }
  else if (wx.id === 'rain') { skyTop = '#333d49'; skyMid = '#5e6b78'; skyLow = '#93a0aa'; }
  else if (overcast) { skyTop = '#5d6b78'; skyMid = '#98a4ae'; skyLow = '#c0c9cf'; }
  else { skyTop = '#3f7fc4'; skyMid = '#a8d4f2'; skyLow = '#d9eefb'; }
  const hz = Math.min(0.9, Math.max(0.08, 0.55 - altFt / 22000));
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, skyTop);
  sky.addColorStop(hz, skyMid);
  sky.addColorStop(1, skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  // 夜晚星空（稀疏星点，随视线上移缓慢滚动）
  if (night) {
    const t = finite(st.stats && st.stats.totalTime);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (let i = 0; i < 70; i++) {
      const sx = (i * 137.5) % W, sy = (i * 89.3 + t * 1.5) % (H * 0.55);
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
  }

  const latDev = finite(st.pos.x);
  const hdgErr = (((finite(st.heading) - st.rwy.headingDeg) + 540) % 360) - 180;  // 相对跑道航向的偏航角

  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.rotate(-roll * Math.PI / 180);
  ctx.translate(0, pitch * K);
  // 航向偏离跑道时整条跑道在画面里跟着转/平移（真实进近里就是这个感觉）
  ctx.rotate(-Math.max(-30, Math.min(30, hdgErr)) * Math.PI / 180 * 0.85);
  const f = (H / 2) / Math.tan(31 * Math.PI / 180);
  ctx.translate(-f * latDev / 240, 0);

  // ---- 地面 ----
  ctx.fillStyle = night ? '#152018' : dusk ? '#455138' : overcast ? '#4f6242' : '#5b7a49';
  ctx.fillRect(-W * 1.5, 0, W * 3.0, H * 1.8);
  ctx.fillStyle = night ? 'rgba(30,55,70,.55)' : dusk ? 'rgba(220,160,110,.45)' : 'rgba(160,196,170,.5)';
  ctx.fillRect(-W * 1.5, -10, W * 3.0, 10);

  // ---- 跑道透视投影 ----
  const camH = Math.max(7.5, finite(st.pos.y) + 7.5);
  const P = (lat, dist) => [f * lat / dist, f * camH / dist];
  const wHalf = Math.max(22, finite(st.rwy && st.rwy.widthM, 60) / 2);
  const dNear = 1.2, dFar = 6000;
  const q = [P(-wHalf, dNear), P(wHalf, dNear), P(wHalf, dFar), P(-wHalf, dFar)];
  ctx.beginPath();
  ctx.moveTo(q[0][0], q[0][1]); ctx.lineTo(q[1][0], q[1][1]);
  ctx.lineTo(q[2][0], q[2][1]); ctx.lineTo(q[3][0], q[3][1]);
  ctx.closePath();
  ctx.fillStyle = night ? '#232a30' : '#3d4952';
  ctx.fill();

  // 跑道边线
  ctx.strokeStyle = night ? 'rgba(200,210,220,.5)' : 'rgba(242,246,250,.92)';
  ctx.lineWidth = 3;
  for (const sgn of [-1, 1]) {
    const a1 = P(sgn * wHalf, dNear), a2 = P(sgn * wHalf, dFar);
    ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
  }

  // 中线虚线：按地速滚动，透视缩放
  const dashLen = 45, cycle = 82;
  const phase = (flight ? flight.gndScroll : 0) % cycle;
  ctx.fillStyle = night ? 'rgba(215,225,235,.75)' : 'rgba(246,249,251,.95)';
  for (let i = 0; i < 46; i++) {
    const d0 = i * cycle - phase + 9;
    if (d0 < 26) continue;   // 近处那一段会糊成大白三角，跳过
    const d1 = d0 + dashLen;
    const p0 = P(0, d0), p1 = P(0, d1);
    const w0 = Math.max(0.8, f * 1.1 / d0), w1 = Math.max(0.8, f * 1.1 / d1);
    ctx.beginPath();
    ctx.moveTo(p0[0] - w0, p0[1]); ctx.lineTo(p0[0] + w0, p0[1]);
    ctx.lineTo(p1[0] + w1, p1[1]); ctx.lineTo(p1[0] - w1, p1[1]);
    ctx.closePath(); ctx.fill();
  }
  // 横向接缝线（每 200 m 一道）
  ctx.strokeStyle = night ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.18)';
  for (let aDist = 200; aDist <= 1600; aDist += 200) {
    const l = P(-wHalf + 1.2, aDist), r2 = P(wHalf - 1.2, aDist);
    if (l[1] < -40) continue;
    ctx.lineWidth = Math.max(1, f * 0.35 / aDist);
    ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(r2[0], r2[1]); ctx.stroke();
  }
  // 两侧距离标记
  ctx.fillStyle = night ? 'rgba(220,230,240,.5)' : 'rgba(236,240,244,.85)';
  for (let m = 300; m <= 1800; m += 300) {
    for (const sgn of [-1, 1]) {
      const a1 = P(sgn * (wHalf - 2.2), m), a2 = P(sgn * (wHalf - 2.2), m + 90);
      const wa = Math.max(0.7, f * 1.4 / m), wb = Math.max(0.7, f * 1.4 / (m + 90));
      ctx.beginPath();
      ctx.moveTo(a1[0] - wa, a1[1]); ctx.lineTo(a1[0] + wa, a1[1]);
      ctx.lineTo(a2[0] + wb, a2[1]); ctx.lineTo(a2[0] - wb, a2[1]);
      ctx.closePath(); ctx.fill();
    }
  }
  // ---- 黄昏/夜晚：跑道灯（边灯 + 入口绿灯） ----
  if (night || dusk) {
    const lampAlpha = night ? 0.95 : 0.7;
    for (let m = 0; m <= 2400; m += 90) {
      for (const sgn of [-1, 1]) {
        const p = P(sgn * (wHalf + 1.5), Math.max(12, m));
        const rr = Math.max(1.2, Math.min(4.5, f * 1.2 / Math.max(12, m)));
        ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,244,190,${lampAlpha})`; ctx.fill();
      }
    }
    // 入口灯（绿色横排）
    for (let i = -6; i <= 6; i++) {
      const p = P(i * (wHalf / 6.5), 6);
      ctx.beginPath(); ctx.arc(p[0], p[1], 3.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(90,240,120,${lampAlpha})`; ctx.fill();
    }
  }
  ctx.restore();

  // ---- 外视角/自由视角：飞机示意轮廓 ----
  if (flight && flight.camMode !== 0) {
    const size = Math.min(H, W) * (flight.camMode === 2 ? 0.16 : 0.20);
    planeSilhouette(ctx, W * 0.5, H * 0.72, size, st.ac, roll, flight.camMode === 2);
  } else if (flight && flight.camMode === 0) {
    // 座舱视角：加一点窗框暗角，避免画面太空
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  // ---- 天气：雨滴 / 阴天整体压暗 ----
  if (wx.rain) drawRain(ctx, W, H, dt);
  if (wx.id === 'rain' || overcast) {
    ctx.fillStyle = `rgba(10,18,26,${wx.id === 'rain' ? 0.30 : 0.16})`;
    ctx.fillRect(0, 0, W, H);
  }

  // 姿态零线参考
  ctx.strokeStyle = 'rgba(255,255,255,.32)';
  ctx.lineWidth = 1.5;
  const lineY = cy + pitch * K;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 96, lineY); ctx.lineTo(W / 2 - 26, lineY);
  ctx.moveTo(W / 2 + 26, lineY); ctx.lineTo(W / 2 + 96, lineY);
  ctx.stroke();

  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.textAlign = 'center';
  const labelY = H > W ? H * 0.30 : 22;
  ctx.fillText(`2D 视图 · WebGL 已禁用 · ${st.wx.name} · ${night ? '夜晚' : dusk ? '黄昏' : '白天'}`, W / 2, labelY);
  ctx.textAlign = 'left';
}

// 雨滴：位置按时间循环下坠，斜向线条
function drawRain(ctx, W, H, dt) {
  if (!flight) return;
  if (!flight._rain) {
    flight._rain = [];
    for (let i = 0; i < 130; i++) {
      flight._rain.push({ x: Math.random() * (W + 120) - 60, y: Math.random() * H, len: 14 + Math.random() * 26, spd: 260 + Math.random() * 320 });
    }
  }
  const dts = Math.min(0.05, finite(dt, 0.016));
  ctx.strokeStyle = 'rgba(200,222,240,.42)';
  ctx.lineWidth = 1.4;
  for (const r of flight._rain) {
    r.y += r.spd * dts;
    if (r.y > H + 30) { r.y = -40 - Math.random() * 60; r.x = Math.random() * (W + 120) - 60; }
    ctx.beginPath();
    ctx.moveTo(r.x, r.y);
    ctx.lineTo(r.x - r.len * 0.22, r.y + r.len);
    ctx.stroke();
  }
}

// 飞机示意轮廓（2D 降级视图的外视角用）
function planeSilhouette(ctx, cx, cyy, size, ac, roll, orbit) {
  ctx.save();
  ctx.translate(cx, cyy);
  ctx.rotate((orbit ? 0.35 : 0) + finite(roll) * Math.PI / 180 * 0.4);
  ctx.scale(1, 0.62);
  const L = size, ws = size * (ac.id === 'c172' ? 0.34 : 0.42);
  const body = 'rgba(228,238,248,.95)';
  ctx.fillStyle = body;
  // 机身
  ctx.beginPath();
  ctx.ellipse(0, 0, ws * 0.14, L * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();
  // 主翼
  ctx.beginPath();
  ctx.moveTo(-ws, L * 0.02); ctx.lineTo(ws, L * 0.02);
  ctx.lineTo(ws * 0.86, L * 0.02 + L * 0.17); ctx.lineTo(-ws * 0.86, L * 0.02 + L * 0.17);
  ctx.closePath(); ctx.fill();
  // 平尾
  ctx.beginPath();
  ctx.moveTo(-ws * 0.42, -L * 0.42); ctx.lineTo(ws * 0.42, -L * 0.42);
  ctx.lineTo(ws * 0.34, -L * 0.42 + L * 0.08); ctx.lineTo(-ws * 0.34, -L * 0.42 + L * 0.08);
  ctx.closePath(); ctx.fill();
  // 机头
  ctx.beginPath();
  ctx.ellipse(0, L * 0.46, ws * 0.11, L * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const audio = createAudio();

// 全局共享输入控制器（UI 只绑定一次，跨飞行复用）
const input = new InputController({
  sensitivity: settings.sensitivity,
  deadzone: settings.deadzone,
  onAction: (a) => { if (a === 'debug') { toggleDebug(); return; } flightAction(a); },
});

// 切后台/失焦：清空输入并安全暂停（回来后可继续），避免“后台里飞机自己转”
installInputSafety(input, {
  onPause: (why) => {
    if (!flight || flight.over) return;
    if (why === 'visibility' || why === 'blur') {
      if (!flight.paused) togglePause(true, '已切换到后台，自动暂停');
    } else if (why === 'rotate' || why === 'resize-rotate') {
      if (flight) { flight.st.rollRate = 0; flight.st.yawRate = 0; }
      toast('屏幕方向变化：已复位操纵输入');
    }
  },
});

// ---- 横屏引导与全屏/方向锁定 ----
let gateDismissed = false;
function isPortrait() { return innerHeight > innerWidth; }
function showOrientGate() {
  if (gateDismissed) return false;
  if (!$('orientGate')) return false;
  $('orientGate').classList.remove('hidden');
  return true;
}
function hideOrientGate() { $('orientGate').classList.add('hidden'); }
async function enterLandscapeMode() {
  // 顺序：先全屏（必须在用户手势内），再尝试锁方向；失败不阻断游戏
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch { /* 用户拒绝或浏览器不支持，忽略 */ }
  try {
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
  } catch { /* Android Chrome 在非全屏/桌面端会拒绝，保留手动旋转提示 */ }
  gateDismissed = true;
  hideOrientGate();
  setTimeout(resize, 250);
}
if ($('btnGoLandscape')) $('btnGoLandscape').onclick = () => enterLandscapeMode();
if ($('btnGateClose')) $('btnGateClose').onclick = () => { gateDismissed = true; hideOrientGate(); resize(); };
window.addEventListener('orientationchange', () => { if (!isPortrait()) { gateDismissed = true; hideOrientGate(); } setTimeout(resize, 200); });

// ---- 调试数据面板（F3 或设置项开启；正式版默认关闭）----
function toggleDebug(force) {
  const on = force === undefined ? !settings.debug : !!force;
  settings.debug = on;
  saveSettings(settings);
  const p = $('debugPanel');
  if (p) p.classList.toggle('hidden', !on);
  if (on && !flight) toast('调试面板只在飞行中显示数据');
}
function updateDebugPanel() {
  const p = $('debugPanel');
  if (!p || settings.debug === false || !flight) return;
  const st = flight.st, d = st.derived, c = flight.input.ctl, s = flight.input.stick;
  const fps = flight._fps || 0, dt = flight._dtMs || 0;
  const windKt = (st.wx && st.wx.windKt) || 0;
  const lines = [
    `FPS ${fps.toFixed(0)}  dt ${dt.toFixed(1)}ms`,
    `PITCH IN ${c.elevator.toFixed(3)}   STICK ${s.y.toFixed(2)}${s.active ? ' (ACTIVE)' : ' (IDLE)'}`,
    `ROLL  IN ${c.aileron.toFixed(3)}   STICK ${s.x.toFixed(2)}`,
    `YAW   IN ${c.rudder.toFixed(3)}   RUD ${flight.input.rudderTouch}`,
    `THR   IN ${c.throttle.toFixed(2)}  BRAKE ${c.brake ? 1 : 0}`,
    `HDG ${d.heading.toFixed(1)}  TRACK ${d.trackDeg.toFixed(1)}  DRIFT ${d.driftDeg.toFixed(1)}`,
    `PITCH ${st.pitch.toFixed(1)}  ROLL ${st.roll.toFixed(1)}  AOA ${d.alphaDeg.toFixed(1)}/${Math.round(d.alphaCrit)}  NZ ${d.loadFactor.toFixed(2)}g/${d.loadLimit}`,
    `RATES p${(st.pitchRate || 0).toFixed(2)} r${(st.rollRate || 0).toFixed(2)} y${(d.yawRate || 0).toFixed(2)}`,
    `WIND ${windKt}kt @${st.windDirDeg}°  DRIFT BY WIND ${d.driftDeg.toFixed(1)}°`,
    `DISTURB roll ${(st.disturb && st.disturb.roll || 0).toFixed(2)}°  yaw ${(st.disturb && st.disturb.yaw || 0).toFixed(2)}°/s  ASSIST ${st.assist}  ${st.onGround ? 'GND' : 'AIR'}`,
  ];
  p.textContent = lines.join('\n');
}

function setLoad(pct, text) {
  $('loading').classList.remove('hidden');
  $('loadFill').style.width = pct + '%';
  $('loadText').textContent = text;
  $('loadError').classList.add('hidden');
  $('loadBack').classList.add('hidden');
}
function loadError(msg) {
  const e = $('loadError');
  if (!msg) { e.classList.add('hidden'); e.textContent = ''; return; }
  $('loadText').textContent = '初始化失败';
  e.textContent = msg;
  e.classList.remove('hidden');
  $('loadBack').classList.remove('hidden');
}
$('loadBack').onclick = () => { $('loading').classList.add('hidden'); show('menu'); };
const frame = () => new Promise(r => requestAnimationFrame(r));

async function startFlight() {
  try {
    setLoad(8, '正在初始化渲染器…');
    await frame();
    if (!renderer && !ctx2d) {
      renderer = createWebGL();
      if (renderer) {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
      }
      if (!renderer) {
        // 没有 WebGL：切 2D 简化视图，飞行物理/仪表/操控完全照旧，只是画面变成 2D
        if (!initRender2D()) {
          loadError('无法初始化任何渲染方式（WebGL 与 2D 都不可用），请换用 Chrome / Safari 打开。');
          return;
        }
        loadError('');            // 清掉可能残留的错误框
        toast('本浏览器禁用 WebGL，已自动切到 2D 简化视图（物理、仪表、操控完整可用）', 5200);
      }
    }
    const qp = qualityParams(settings.quality);
    if (renderer) {
      renderer.setPixelRatio(qp.pixelRatio);
      renderer.shadowMap.enabled = !!qp.shadows;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const ac = getAircraft(cfg.aircraftId);
    const ap = getAirport(cfg.airportId);
    const rwy = ap.runways[cfg.runwayIdx];
    const wx = getWeather(cfg.weatherId);

    setLoad(30, '正在生成机场与地形…');
    await frame();
    if (flight) cleanupFlight();
    // V4.0：航班模式——生成计划，目的地机场按真实方位/标高一并渲染
    const plan = currentPlan();
    let destOpt = null;
    if (plan) {
      const dw = localToWorld(plan.destLocal.x, plan.destLocal.z, rwy.headingDeg);
      destOpt = { airport: plan.destAp, runway: plan.destRwy, worldPos: dw, relElevM: plan.destGroundRelM };
    }
    const world = createWorld(THREE, { airport: ap, runway: rwy, weather: wx, timeId: cfg.timeId, quality: qp, dest: destOpt });
    if (renderer) applyEnvironment(world.scene);

    setLoad(55, '正在装配飞机…');
    await frame();
    const built = buildAircraftModel(ac);
    world.scene.add(built.group);
    // 驾驶舱内部 3D 场景（V4.0：三机型均有，按机型家族分型；仅驾驶舱视角可见）
    let cockpit = null;
    try {
      cockpit = buildCockpit(ac);
      built.group.add(cockpit.group);
      built.parts.cockpit = cockpit;
    } catch (e) { console.warn('cockpit build failed', e); cockpit = null; }

    setLoad(75, '正在初始化飞行动力学…');
    await frame();
    const st = createFlight({
      aircraft: ac, airport: ap, runway: rwy,
      fuelKg: Math.round(ac.fuelCapKg * cfg.fuelFrac),
      weatherPreset: wx, windDirDeg: cfg.windDirDeg,
      assist: settings.assist,
      plan, pax: cfg.pax, cargoKg: cfg.cargoKg,
    });
    st._startWall = new Date().toISOString();
    // 起飞性能核对：跑道余量不足就直接提示（不隐藏，玩家要自己判断是否还要起飞）
    const perf = perfOf(ac, ap, rwy);
    st.perf = perf;
    if (!perf.chk.ok) {
      setTimeout(() => toast(`⚠ 跑道可能不够：起飞滑跑约 ${perf.chk.needM} m（含裕度），跑道可用 ${perf.chk.availableM} m`, 5200), 900);
    } else if (perf.chk.tight) {
      setTimeout(() => toast(`跑道偏紧：起飞滑跑约 ${perf.chk.needM} m / 可用 ${perf.chk.availableM} m，建议减油或换长跑道`, 4600), 900);
    }

    // 复位共享输入
    input.ctl.throttle = 0; input.ctl.elevator = 0; input.ctl.aileron = 0; input.ctl.rudder = 0; input.ctl.brake = false;
    input.stick.x = 0; input.stick.y = 0; input.stick.active = false;
    input.rudderTouch = 0; input.brakeTouch = false;
    input.sensitivity = settings.sensitivity;
    input.deadzone = settings.deadzone;
    input.attach();
    input.resetAll('start-flight');

    flight = {
      st, world, built, input, cockpit, camMode: 0, paused: false, over: false,
      orbit: { yaw: 0.6, pitch: 0.25, dist: ac.lengthM * 2.2 },
      chasePos: null, lastHud: 0, saved: false, crashTimer: 0,
      toastFlags: {}, timeId: cfg.timeId, wasOnGround: true,
      ap: createAutopilot(), simRate: 1, revOn: false, prevSnap: null,   // V4.0
      door: createDoor(), look: { yaw: 0, pitch: 0 },                    // V5.1
      doorHinted: false,
    };
    // 先跑一步物理：确保 derived 完整，加载遮罩消失前不会露出 NaN
    stepFlight(st, { throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false }, 1 / 60);
    syncApBtns();
    if ($('btnRev')) $('btnRev').classList.remove('toggled');
    $('btnFail').classList.remove('toggled');
    $('hudLeft').textContent = '';
    $('hudRight').textContent = '';
    const gc = $('gauges').getContext('2d');
    gc.clearRect(0, 0, $('gauges').width, $('gauges').height);
    audio.start();
    audio.set({ sound: settings.sound, alert: settings.alerts });
    bindFlightUI();
    flight.baseDpr = renderer ? qp.pixelRatio : 1;
    applyCamVisibility();
    if (input._setThrUI) input._setThrUI(0);
    updateSysBtns();
    resize();
    show('flight');
    if (isPortrait()) showOrientGate();
    setLoad(100, '准备就绪');
    setTimeout(() => $('loading').classList.add('hidden'), 250);
    // V5.1：故障与起始阶段（开始页选的，真正作用到系统上）
    const failNotes = applyFailures(st);
    if (failNotes.length) setTimeout(() => toast('⚠ ' + failNotes.join('；'), 5200), 700);
    if (cfg.startPhase && cfg.startPhase !== 'parked') jumpToPhase(cfg.startPhase);
    else toast('停机位：舱门已关闭、发动机已关车 · 点「启动发动机」开始', 4600);
    flight.raf = requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    loadError('飞行模拟器初始化失败：' + (err && err.message ? err.message : err));
  }
}

function cleanupFlight() {
  if (!flight) return;
  cancelAnimationFrame(flight.raf);
  input.detach();
  try { flight.world.dispose(); } catch (e) { /* 释放失败不影响流程 */ }
  audio.dispose();
  flight = null;
}

function flightAction(a) {
  if (!flight || flight.over) return;
  const st = flight.st, ac = st.ac;
  if (a === 'gear') {
    if (ac.gearFixed) { toast('C172 为固定起落架，无需收放'); return; }
    if (flight.st.gearFail) { toast('⚠ 起落架故障：无法收放'); return; }
    // WOW（Weight-on-Wheels）安全锁：地面未离地禁止收起落架
    if (st.onGround && st.gearPos > 0.9) {
      toast('⚠ 地面安全锁（WOW）：飞机尚未离地，起落架不能收起');
      audio.click();
      return;
    }
    st.gearTarget = st.gearTarget > 0.5 ? 0 : 1;
    toast(st.gearTarget ? '起落架放下中…' : '起落架收起中…');
  } else if (a === 'flap') {
    cycleFlap();
  } else if (a === 'camera') {
    flight.camMode = (flight.camMode + 1) % 6;
    flight._camInit = false;
    applyCamVisibility();
    toast(['驾驶舱视角', '外部跟随视角', '飞机侧面视角', '飞机后方视角', '正前方视角', '自由观察视角'][flight.camMode]);
  } else if (a === 'pause') {
    togglePause(true);
  } else if (a === 'engine') {
    toggleEngine();
  }
}
function applyCamVisibility() {
  if (!flight) return;
  const inCockpit = flight.camMode === 0;
  // 驾驶舱视角：隐藏机体（避免看到自己机身内部）+ 显示驾驶舱；外部视角反之
  // 只有真的建了驾驶舱模型才隐藏机体（否则驾驶舱视角会看到空镜）
  const hideBody = inCockpit && !!flight.cockpit;
  (flight.built.parts.cockpitHide || []).forEach(o => { o.visible = !hideBody; });
  if (flight.cockpit) flight.cockpit.setVisible(inCockpit && !!flight.cockpit);
  audio.setSpatial(inCockpit);
  // 悬浮式仪表条：驾驶舱视角用 3D 显示屏代替，不再叠加一块"漂浮 UI"
  const gm = document.getElementById('gauges');
  if (gm) gm.style.display = (settings.showGauges && !inCockpit) ? '' : 'none';
  // 调试信息只在开发者调试开关打开时出现
  const dp = document.getElementById('debugPanel');
  if (dp) dp.classList.toggle('hidden', !settings.debug || inCockpit);
}
// ---- 固定 960×540 设计空间：竖屏时自动旋转 90°，不依赖全屏/系统横屏锁 ----
const STAGE_W = 960, STAGE_H = 540;
let stageScale = 1;
// ===================== V5.1：飞行阶段跳转 =====================
// 任务书第六条：允许直接进入停机位/滑行/起飞/爬升/巡航/下降/进近/最终进近/降落。
// 这里的实现是"SNAP"——直接把位置/高度/速度/姿态/构型/发动机设成该阶段的
// 典型真实值，然后让物理继续跑（不是把飞机瞬间挪到地面了事：空中阶段的
// 高度、速度、姿态、起落架、襟翼、下滑角都是按该阶段真实参数给的）。
const PHASE_SETUP = {
  // kt = 地面滑跑速度（≈地速）；gsKt = 空中地速（高空 TAS 远大于 IAS，必须分开给，
  // 否则按 IAS 设速度会让飞机一进入巡航就掉高度、被判定为下降阶段）
  // 位置语义：inRwy = 沿跑道长度的比例（0 入口、1 末端）；distM = 跑道入口外侧的米数（进近方向）
  parked:  { ground: true,  inRwy: 0.03, kt: 0,   gear: 1, flap: 0,  eng: false, pitch: 0,  thr: 0 },
  taxi:    { ground: true,  inRwy: 0.05, kt: 12,  gear: 1, flap: 0,  eng: true,  pitch: 0,  thr: 0.22 },
  takeoff: { ground: true,  inRwy: 0.45, kt: 105, gear: 1, flap: 2,  eng: true,  pitch: 5,  thr: 0.98 },
  climb:   { ground: false, distM: 1200,  altM: 330,  gsKt: 250, gear: 0, flap: 0,  eng: true, pitch: 12, vs: 6,   thr: 0.96 },
  cruise:  { ground: false, distM: 26000, altM: null, gsKt: 465, gear: 0, flap: 0,  eng: true, pitch: 2,  vs: 0,   thr: 0.78 },
  descent: { ground: false, distM: 16000, altM: 2400, gsKt: 400, gear: 0, flap: 0,  eng: true, pitch: -2.5, vs: -6, thr: 0.46 },
  // 进近/最终进近用"距跑道入口的绝对距离"给位置（distM），高度由 3° 下滑道几何决定，
  // 这样跑道就在正前方可见范围内（旧版按跑道长度比例算，5 km 外跑道只有几个像素）
  approach:{ ground: false, distM: 9000, altM: null, gsKt: 185, gear: 1, flap: 15, eng: true, pitch: -3, thr: 0.45, onSlope: 3 },
  final:   { ground: false, distM: 1500, altM: null, gsKt: 148, gear: 1, flap: 30, eng: true, pitch: -3, thr: 0.38, onSlope: 3 },
  // 降落：接地后 30% 处（剩余约 2.7 km 用于减速脱离，别把玩家扔在跑道尽头）
  landing: { ground: true,  inRwy: 0.30, kt: 132, gear: 1, flap: 30, eng: true,  pitch: 0,  thr: 0.15 },
};
const PHASE_CN = {
  parked: '停机位', taxi: '滑行', takeoff: '起飞滑跑', climb: '初始爬升', cruise: '巡航',
  descent: '下降', approach: '进近', final: '最终进近', landing: '降落',
};

function jumpToPhase(key) {
  if (!flight) return;
  const st = flight.st, ac = st.ac;
  const S = PHASE_SETUP[key];
  if (!S) return;
  const L = st.rwy.lengthM;
  const KT = 0.5144;
  // 跑道本地系 z：0 = 入口，-L = 末端，正 z = 入口外侧的进近方向
  const z = S.distM != null ? S.distM : -L * (S.inRwy || 0);
  // 高度：巡航用设置值；进近/最终进近用 3° 下滑道上的高度（几何自洽）
  let y;
  if (S.onSlope) y = Math.abs(z) * Math.tan(S.onSlope * Math.PI / 180);
  else if (S.altM != null) y = S.altM;
  else y = (cfg.cruiseAltFt || 35000) * 0.3048;

  st.pos.x = 0; st.pos.y = S.ground ? 0 : y; st.pos.z = z;
  st.heading = st.rwy.headingDeg;
  st.pitch = S.pitch; st.roll = 0; st.pitchRate = 0; st.rollRate = 0; st.yawRate = 0;
  const vMs = (S.gsKt != null ? S.gsKt : S.kt) * KT;
  st.vel.x = 0; st.vel.y = S.ground ? 0 : (S.vs || 0); st.vel.z = -vMs;
  st.onGround = !!S.ground;
  st.gearTarget = S.gear; st.gearPos = S.gear;
  st.flapTarget = S.flap; st.flapPos = S.flap;
  st.parkBrake = !!S.ground && key === 'parked';
  st.crashed = false; st.damaged = false; st.gearUpLanding = false;
  // landing 是「刚落地」：wasAirborne 必须为 true，否则 phase.js 会把它判成起飞滑跑
  st.stats.wasAirborne = !S.ground || key === 'landing';
  st.stats.takeoffSpeedKt = S.ground ? 0 : (ac.vrKt || 145);
  st.phase = key === 'landing' ? 'rollout' : key;
  // 刚接地标记：phase.js 用它把高速地面状态判成"接地滑跑"而不是"起飞滑跑"
  if (key === 'landing') { st.stats.touchdown = true; st.stats.touchdownAt = st.stats.totalTime; }
  st._tdHold = 0;
  if (S.eng && !st.eng.on) { startEngine(st.eng); audio.engineStart(); }
  if (!S.eng && st.eng.on) { stopEngine(st.eng); }
  // 客舱门：空中强制关闭；地面保持关闭（玩家自己开）
  if (flight.door) { flight.door.pos = 0; flight.door.target = 0; }
  // AP 一律断开，避免跳阶段后与遗留模式打架
  disconnectAutopilot(flight.ap);
  // 油门同步（物理下一步就用这个值；必须走 setThrottle，只改 ctl 会被下一帧覆盖）
  if (input.setThrottle) input.setThrottle(S.thr); else input.ctl.throttle = S.thr;
  if (input._setThrUI) input._setThrUI(S.thr);
  // 跑一步物理，让 derived / 悬架 / 接触点立刻自洽（避免跳完第一帧是旧数据）
  stepFlight(st, { throttle: S.thr, elevator: 0, aileron: 0, rudder: 0, brake: false }, 1 / 60);
  flight._camInit = false;
  if (key === 'landing' || key === 'final') {
    flight.camMode = 0; flight._camInit = false;
    if (flight.look) { flight.look.yaw = 0; flight.look.pitch = 0; }
    applyCamVisibility();
  }
  syncApBtns(); updateSysBtns();
  toast(`已切到「${PHASE_CN[key] || key}」：${Math.round(S.gsKt != null ? S.gsKt : S.kt)} kt · ${Math.round(st.pos.y)} m AGL`, 3200);
}

// 故障实际生效（任务书第七条：故障要真的影响系统，不只是弹字）
function applyFailures(st) {
  const t = cfg.failType, lv = cfg.failLevel;
  st.failures = { type: t === 'none' ? 'none' : t, level: lv === 'none' ? 'none' : lv };
  if (t === 'none' || lv === 'none') return [];
  const hard = lv === 'severe' || lv === 'random';
  const notes = [];
  if (t === 'engine') { st.eng.failed = true; notes.push('发动机故障：推力衰减，需立即处置'); }
  else if (t === 'single') { st.eng.thrustScale = hard ? 0.35 : 0.55; notes.push(`单发失效：可用推力约 ${Math.round((st.eng.thrustScale) * 100)}%`); }
  else if (t === 'hyd') {
    const k = hard ? 0.4 : 0.6;
    st.ac = { ...st.ac,
      elevRatePctPerS: (st.ac.elevRatePctPerS || 3.2) * k,
      ailRatePctPerS: (st.ac.ailRatePctPerS || 4.4) * k,
      rudRatePctPerS: (st.ac.rudRatePctPerS || 3.4) * k };
    notes.push('液压故障：舵面作动速率下降，操纵变迟缓');
  } else if (t === 'gear') { st.gearFail = true; notes.push('起落架故障：无法收放（保持当前构型）'); }
  else if (t === 'flap') { st.flapFail = true; notes.push('襟翼故障：襟翼锁定在当前档位'); }
  else if (t === 'nav') { st.navFail = true; notes.push('导航故障：航路/航点信息不可用'); }
  else if (t === 'instr') { st.instFail = true; notes.push('仪表故障：部分仪表数据不可信'); }
  else if (t === 'elec') { st.elecFail = true; notes.push('电气故障：发电机脱网，备用电源供电'); }
  else if (t === 'press') { st.pressFail = true; notes.push('失压：客舱高度上升，需下降高度'); }
  else if (t === 'smoke') { st.smokeFail = true; notes.push('烟雾/火警：立即执行应急程序'); }
  return notes;
}

function cycleFlap() {
  const st = flight.st, steps = st.ac.flapSteps;
  if (st.flapFail) { toast('⚠ 襟翼故障：襟翼锁定，无法动作'); return; }
  const cur = steps.indexOf(st.flapTarget);
  const next = (cur + 1) % steps.length;
  st.flapTarget = steps[next];
  toast(`襟翼 ${flapLabel(st.ac, steps[next])}`);
}
function toggleEngine() {
  const st = flight.st;
  if (st.eng.on) { stopEngine(st.eng); audio.engineStop(); toast('发动机已关车'); }
  else {
    if (startEngine(st.eng)) { audio.engineStart(); toast('发动机启动中…'); }
    else toast('无燃油，无法启动！');
  }
  updateSysBtns();
}
function togglePause(on, note) {
  if (!flight) return;
  flight.paused = on;
  $('pauseMenu').classList.toggle('hidden', !on);
  if (on) {
    input.resetAll('pause');            // 暂停即清空操纵，恢复后不会“自己还在转”
    flight.st.rollRate = 0; flight.st.yawRate = 0;
    renderPauseSettings();
    if (note) toast(note, 3000);
  }
}
function renderPauseSettings() {
  $('pauseSens').value = Math.round(settings.sensitivity * 100);
  $('pauseSensVal').textContent = settings.sensitivity.toFixed(2) + '×';
  $('pauseGauges').checked = !!settings.showGauges;
  $('pauseSound').checked = !!settings.sound;
  if ($('pauseVolume')) { $('pauseVolume').value = Math.round((settings.volume ?? 0.85) * 100); }
  if ($('pauseVolVal')) $('pauseVolVal').textContent = Math.round((settings.volume ?? 0.85) * 100) + '%';
  document.querySelectorAll('#pauseQuality .chip').forEach(ch => ch.classList.toggle('sel', ch.dataset.q === settings.quality));
  document.querySelectorAll('#pauseAssist .chip').forEach(ch => ch.classList.toggle('sel', +ch.dataset.a === settings.assist));
  const rate = flight ? (flight.simRate || 1) : 1;
  document.querySelectorAll('#pauseRate .chip').forEach(ch => ch.classList.toggle('sel', +ch.dataset.r === rate));
  if (flight && flight.st && flight.st.failures && flight.st.failures.type !== 'none') {
    document.querySelectorAll('#pausePhase .chip').forEach(c => c.classList.remove('sel'));
  }
}
function applyQualityLive() {
  const qp = qualityParams(settings.quality);
  if (renderer) {
    renderer.setPixelRatio(qp.pixelRatio);
    renderer.shadowMap.enabled = !!qp.shadows;
  }
  if (flight && flight.world && flight.world.setQuality) flight.world.setQuality(qp);
  resize();
  toast('画质已切换：' + ({ low: '低', medium: '中', high: '高' }[settings.quality] || settings.quality));
}

let uiBound = false;
function bindFlightUI() {
  if (uiBound) return;
  uiBound = true;
  bindStick($('stick'), $('stickKnob'), input);
  bindHold($('rudL'), () => { input.rudderTouch = -1; }, () => { input.rudderTouch = 0; });
  bindHold($('rudR'), () => { input.rudderTouch = 1; }, () => { input.rudderTouch = 0; });
  input._setThrUI = bindThrottle($('thrTrack'), $('thrFill'), input);
  $('btnEngine').onclick = () => flightAction('engine');
  $('btnFlap').onclick = () => flightAction('flap');
  $('btnGear').onclick = () => flightAction('gear');
  // ================= V5.1：右侧主按钮 + 抽屉面板（RFS 风格） =================
  // 设计目标（任务书第三条）：主视野只留 5 个主按钮，功能全部收进抽屉；
  // 打开抽屉不会暂停飞行；一次只开一组，点同一主按钮或 ✕ 收起。
  const DRAWERS = { sys: '飞机系统', ap: '自动驾驶', eng: '发动机', cam: '视角', nav: '导航' };
  const PRIMARY = { sys: 'mSys', ap: 'mAp', eng: 'mEng', cam: 'mCam', nav: 'mNav' };
  let curDrawer = '';
  function closeDrawer() {
    curDrawer = '';
    $('drawer').classList.add('hidden');
    $('flight').classList.remove('drawerOpen');
    Object.values(PRIMARY).forEach(id => { const b = $(id); if (b) b.classList.remove('on'); });
  }
  function openDrawer(g) {
    if (!DRAWERS[g]) return;
    if (curDrawer === g) { closeDrawer(); return; }     // 再点一次 = 收起
    curDrawer = g;
    $('drawer').classList.remove('hidden');
    $('drawerTitle').textContent = DRAWERS[g];
    document.querySelectorAll('#drawer .dgroup').forEach(el => el.classList.remove('show'));
    const grp = $('dg' + g[0].toUpperCase() + g.slice(1));
    if (grp) grp.classList.add('show');
    Object.entries(PRIMARY).forEach(([k, id]) => { const b = $(id); if (b) b.classList.toggle('on', k === g); });
    $('flight').classList.add('drawerOpen');
    if (g === 'nav') renderNavDrawer();
    if (g === 'eng') updateEngState();
    if (g === 'ap') syncApBtns();
  }
  $('mSys').onclick = () => openDrawer('sys');
  $('mAp').onclick = () => openDrawer('ap');
  $('mEng').onclick = () => openDrawer('eng');
  $('mCam').onclick = () => openDrawer('cam');
  $('mNav').onclick = () => openDrawer('nav');
  $('drawerClose').onclick = closeDrawer;
  // 供自动化测试与排障直接开抽屉
  if (window.__HFS) { window.__HFS.openDrawer = openDrawer; window.__HFS.closeDrawer = closeDrawer; }

  $('btnEngine').onclick = () => flightAction('engine');
  $('btnFlap').onclick = () => flightAction('flap');
  $('btnGear').onclick = () => flightAction('gear');
  $('btnPause').onclick = () => togglePause(true);

  // ---- 视角：6 个（驾驶舱 / 跟随 / 侧面 / 后方 / 正前方 / 自由） ----
  const CAM_NAMES = ['驾驶舱视角', '外部跟随视角', '飞机侧面视角', '飞机后方视角', '正前方视角', '自由观察视角'];
  function setCam(mode) {
    if (!flight) return;
    flight.camMode = mode;
    flight._camInit = false;
    if (mode === 0) { flight.look.yaw = 0; flight.look.pitch = 0; }
    applyCamVisibility();
    syncCamBtns();
    if (mode !== 0) toast(CAM_NAMES[mode] || '', 1400);
  }
  function syncCamBtns() {
    if (!flight) return;
    const map = { camCockpit: 0, camChase: 1, camSide: 2, camTail: 3, camNose: 4, camFree: 5 };
    Object.entries(map).forEach(([id, m]) => { const b = $(id); if (b) b.classList.toggle('on', flight.camMode === m); });
  }
  $('camCockpit').onclick = () => setCam(0);
  $('camChase').onclick = () => setCam(1);
  $('camSide').onclick = () => setCam(2);
  $('camTail').onclick = () => setCam(3);
  $('camNose').onclick = () => setCam(4);
  $('camFree').onclick = () => setCam(5);
  if (window.__HFS) window.__HFS.setCam = setCam;

  // ---- 视线上/下/左/右（驾驶舱内转头，松手不自动回中） ----
  const LOOK_STEP = 0.22;
  function nudgeLook(dy, dp) {
    if (!flight) return;
    if (flight.camMode !== 0) setCam(0);
    flight.look.yaw = Math.max(-1.35, Math.min(1.35, flight.look.yaw + dy));
    flight.look.pitch = Math.max(-0.75, Math.min(0.75, flight.look.pitch + dp));
  }
  $('lookUp').onclick = () => nudgeLook(0, LOOK_STEP);
  $('lookDown').onclick = () => nudgeLook(0, -LOOK_STEP);
  $('lookLeft').onclick = () => nudgeLook(-LOOK_STEP * 1.6, 0);
  $('lookRight').onclick = () => nudgeLook(LOOK_STEP * 1.6, 0);
  $('lookReset').onclick = () => { if (flight) { flight.look.yaw = 0; flight.look.pitch = 0; } };

  // ---- 刹车按钮：点一下切换驻车刹车（不做按住时长/速度门槛，任何时候都能点动） ----
  const bb = $('btnBrake');
  const toggleParkBrake = (e) => {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    const st = flight && flight.st;
    if (!st) return;
    st.parkBrake = !st.parkBrake;
    input.brakeTouch = false;
    toast(st.parkBrake ? '驻车刹车已拉紧' : '驻车刹车已松开');
    updateSysBtns();
  };
  bb.onclick = toggleParkBrake;
  $('btnFinish').onclick = () => endFlight(true);

  // ---- 系统组：扰流板 / 舱门 / 配平 ----
  $('btnSpoiler').onclick = () => {
    if (!flight) return;
    const st = flight.st;
    st.spoilerArmed = !st.spoilerArmed;
    toast(st.spoilerArmed ? '扰流板已预位：接地/刹车时自动放出' : '扰流板已收上', 1800);
    updateSysBtns();
  };
  $('btnDoor').onclick = () => {
    if (!flight) return;
    const door = flight.door;
    const wantOpen = door.target < 0.5;
    const r = requestDoor(door, wantOpen, flight.st);
    toast(r.msg || '舱门动作', 2200);
    updateSysBtns();
  };
  $('btnTrim').onclick = () => {
    if (!flight) return;
    const st = flight.st;
    st.trim = ((st.trim || 0) + 1) % 5 - 2;      // -2..+2 五档循环
    toast(`俯仰配平 ${st.trim > 0 ? '+' : ''}${st.trim}`, 1200);
    updateSysBtns();
  };

  // ---- 发动机组：启动 / 关车 / 反推 / 故障 / 鸟击 ----
  $('btnShutdown').onclick = () => {
    if (!flight) return;
    const st = flight.st;
    if (!st.eng.on) { toast('发动机已处于关车位', 1500); return; }
    if (!st.onGround) { toast('⚠ 空中不能关车（除非模拟双发失效）', 2200); return; }
    stopEngine(st.eng); audio.engineStop();
    disconnectAutopilot(flight.ap);
    toast('发动机已关车', 1800);
    updateSysBtns(); syncApBtns();
  };
  $('btnRev').onclick = () => {
    if (!flight) return;
    if (flight.st.ac.engineKind !== 'jet') { toast('活塞机没有反推', 2000); return; }
    if (!flight.st.onGround) { toast('反推只在地面有效', 1800); return; }
    flight.revOn = !flight.revOn;
    $('btnRev').classList.toggle('toggled', flight.revOn);
    toast(flight.revOn ? '反推已打开（仅地面有效）' : '反推已关闭', 1800);
  };
  $('btnFail').onclick = () => {
    if (!flight) return;
    const eng = flight.st.eng;
    eng.failed = !eng.failed;
    $('btnFail').classList.toggle('toggled', eng.failed);
    toast(eng.failed ? '⚠ 发动机故障（训练模式）：推力将衰减至零' : '发动机故障已排除', 3200);
    updateEngState();
  };
  $('btnBird').onclick = () => {
    if (!flight) return;
    const st = flight.st, d = st.derived;
    const inRoll = st.onGround && d.gsKt > 40;
    const lowAlt = !st.onGround && d.altAglM < 900;
    if (!inRoll && !lowAlt) { toast('鸟击模拟：在起飞滑跑或 3000 ft 以下低空点按才触发', 3000); return; }
    toast('🦅 鸟击！发动机吸入鸟群…', 2600);
    setTimeout(() => {
      if (!flight) return;
      flight.st.eng.failed = true;
      flight.st.damaged = true;
      flight.st.stats.events.push({ t: Math.round(flight.st.stats.totalTime), text: '鸟击：发动机故障' });
      $('btnFail').classList.add('toggled');
    }, 700);
  };

  // ================= 自动驾驶（V5.1） =================
  // 铁律：离地即可接通，不设高度门槛；地面按 AP 只预位（真机也不能地面接管俯仰）。
  const apTap = {};
  function apEngageDefault(ap, st) {
    if (ap.hdg || ap.alt || ap.vs || ap.spd || ap.lnav || ap.app || ap.loc || ap.gs) return;
    ap.hdg = true; ap.tgtHdgDeg = Math.round(st.heading) % 360;
    ap.alt = true; ap.tgtAltM = st.ap.elevM + st.pos.y;
    ap.spd = true; ap.tgtSpdKt = Math.max(120, Math.round((st.derived.iasKt || 150) / 5) * 5);
    ap._thrInt = Math.max(0.3, Math.min(0.95, flight.input.ctl.throttle || 0.5));
  }
  $('apMaster').onclick = () => {
    if (!flight) return;
    const ap = flight.ap, st = flight.st;
    if (ap.on) {
      disconnectAutopilot(ap);
      toast('自动驾驶已断开', 1800);
    } else {
      ap.on = true;
      ap.armed = !!st.onGround;
      apEngageDefault(ap, st);
      toast(st.onGround ? 'AP 已预位：离地后自动接管' : '自动驾驶已接通（HDG+ALT+SPD）', 2400);
    }
    syncApBtns();
  };
  const apModeTap = (key, engage, adjust) => {
    if (!flight) return;
    const now = performance.now();
    const dbl = now - (apTap[key] || 0) < 400;
    apTap[key] = now;
    const ap = flight.ap, st = flight.st;
    if (dbl && ap[key]) { ap[key] = false; toast(key.toUpperCase() + ' 已断开', 1500); syncApBtns(); return; }
    if (!ap[key]) {
      ap[key] = true; ap.on = true; engage(ap, st);
      toast(key.toUpperCase() + ' 已接通', 1500);
    } else adjust(ap, st);
    syncApBtns();
  };
  $('apHdg').onclick = () => apModeTap('hdg',
    (ap, st) => { ap.tgtHdgDeg = Math.round(st.heading) % 360; },
    (ap) => { ap.tgtHdgDeg = (Math.round(ap.tgtHdgDeg) + 15) % 360; });
  $('apAlt').onclick = () => apModeTap('alt',
    (ap, st) => { ap.vs = false; ap.tgtAltM = Math.round((st.ap.elevM + st.pos.y) / 30.48) * 30.48; },
    (ap) => { ap.tgtAltM = Math.min(12500, ap.tgtAltM + 305); });
  $('apVs').onclick = () => apModeTap('vs',
    (ap) => { ap.alt = false; ap.tgtVsFpm = 1000; },
    (ap) => { ap.tgtVsFpm = ap.tgtVsFpm === 1000 ? 0 : ap.tgtVsFpm === 0 ? -1000 : 1000; });
  $('apSpd').onclick = () => apModeTap('spd',
    (ap, st) => { ap.tgtSpdKt = Math.round((st.derived.iasKt || 150) / 5) * 5; },
    (ap, st) => { ap.tgtSpdKt = Math.min(st.ac.vneKt - 15, ap.tgtSpdKt + 10); });
  $('apLnav').onclick = () => {
    if (!flight) return;
    if (!flight.st.plan) { toast('无航班计划：在自定义飞行里选目的地后才能用 NAV', 3200); return; }
    const ap = flight.ap;
    ap.lnav = !ap.lnav;
    if (ap.lnav) { ap.on = true; toast('NAV 已接通：跟随航路点', 1800); }
    else toast('NAV 已断开', 1500);
    syncApBtns();
  };
  const apApproach = (key, label) => {
    if (!flight) return;
    const ap = flight.ap;
    ap[key] = !ap[key];
    if (ap[key]) {
      ap.on = true;
      if (key === 'app') { ap.loc = true; ap.gs = true; }
      toast(`${label} 已预位：对准跑道航向 ${Math.round(flight.st.rwy.headingDeg)}°`, 2600);
    } else {
      if (key === 'app') { ap.loc = false; ap.gs = false; }
      ap.locCaptured = ap.gsCaptured = false;
      toast(`${label} 已断开`, 1500);
    }
    syncApBtns();
    closeDrawer();
  };
  $('apApp').onclick = () => apApproach('app', 'APP 进近');
  $('apLoc').onclick = () => apApproach('loc', 'LOC 航向道');
  $('apGs').onclick = () => apApproach('gs', 'G/S 下滑道');
  // 目标值微调（± 按钮，长按可连点）
  const adjBind = (id, fn) => { const b = $(id); if (b) b.onclick = () => { if (flight) { fn(flight.ap, flight.st); syncApBtns(); } }; };
  adjBind('apSpdDn', (ap, st) => { ap.spd = true; ap.on = true; ap.tgtSpdKt = Math.max(80, (ap.tgtSpdKt || 150) - 5); });
  adjBind('apSpdUp', (ap, st) => { ap.spd = true; ap.on = true; ap.tgtSpdKt = Math.min(st.ac.vneKt - 10, (ap.tgtSpdKt || 150) + 5); });
  adjBind('apHdgDn', (ap) => { ap.hdg = true; ap.on = true; ap.tgtHdgDeg = (Math.round(ap.tgtHdgDeg) + 355) % 360; });
  adjBind('apHdgUp', (ap) => { ap.hdg = true; ap.on = true; ap.tgtHdgDeg = (Math.round(ap.tgtHdgDeg) + 5) % 360; });
  adjBind('apAltDn', (ap) => { ap.alt = true; ap.on = true; ap.vs = false; ap.tgtAltM = Math.max(0, (ap.tgtAltM || 0) - 305); });
  adjBind('apAltUp', (ap) => { ap.alt = true; ap.on = true; ap.vs = false; ap.tgtAltM = Math.min(12500, (ap.tgtAltM || 0) + 305); });
  adjBind('apVsDn', (ap) => { ap.vs = true; ap.on = true; ap.alt = false; ap.tgtVsFpm = Math.max(-6000, (ap.tgtVsFpm || 0) - 500); });
  adjBind('apVsUp', (ap) => { ap.vs = true; ap.on = true; ap.alt = false; ap.tgtVsFpm = Math.min(6000, (ap.tgtVsFpm || 0) + 500); });

  // ---- 导航抽屉 ----
  $('btnHudNav').onclick = () => {
    flight.navBarOn = !flight.navBarOn;
    $('hudNav').classList.toggle('hidden', !flight.navBarOn);
    toast(flight.navBarOn ? '信息条已显示' : '信息条已隐藏', 1400);
  };
  $('btnDebug').onclick = () => {
    settings.debug = !settings.debug;
    saveSettings(settings);
    applyCamVisibility();
    toast(settings.debug ? '调试面板已开' : '调试面板已关', 1400);
  };

  // ---- 驾驶舱手指拖动观察（拖动时不触发按钮） ----
  const glCanvas = $('gl');
  if (glCanvas) {
    let dragId = null, lx = 0, ly = 0;
    glCanvas.addEventListener('pointerdown', (e) => {
      if (!flight || flight.camMode !== 0) return;
      dragId = e.pointerId; lx = e.clientX; ly = e.clientY;
      try { glCanvas.setPointerCapture(e.pointerId); } catch (_) { /* 老内核忽略 */ }
    });
    glCanvas.addEventListener('pointermove', (e) => {
      if (!flight || dragId !== e.pointerId) return;
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX; ly = e.clientY;
      flight.look.yaw = Math.max(-1.35, Math.min(1.35, flight.look.yaw - dx * 0.0026));
      flight.look.pitch = Math.max(-0.75, Math.min(0.75, flight.look.pitch + dy * 0.0022));
    });
    const up = (e) => { if (dragId === e.pointerId) dragId = null; };
    glCanvas.addEventListener('pointerup', up);
    glCanvas.addEventListener('pointercancel', up);
  }

  // 暂停菜单：飞行阶段切换（任务书第六条）
  document.querySelectorAll('#pausePhase .chip, #pausePhase2 .chip').forEach(ch => {
    ch.onclick = () => {
      const p = ch.dataset.p;
      togglePause(false);
      jumpToPhase(p);
    };
  });
  document.querySelectorAll('#pauseRate .chip').forEach(ch => {
    ch.onclick = () => {
      if (!flight) return;
      flight.simRate = +ch.dataset.r || 1;
      document.querySelectorAll('#pauseRate .chip').forEach(c => c.classList.toggle('sel', c === ch));
      toast(`模拟速率 ${flight.simRate}×`, 1400);
    };
  });
  $('pauseSens').addEventListener('input', (e) => {
    settings.sensitivity = +e.target.value / 100;
    input.sensitivity = settings.sensitivity;
    $('pauseSensVal').textContent = settings.sensitivity.toFixed(2) + '×';
    saveSettings(settings);
  });
  document.querySelectorAll('#pauseQuality .chip').forEach(ch => {
    ch.onclick = () => {
      settings.quality = ch.dataset.q; saveSettings(settings);
      applyQualityLive(); renderPauseSettings();
    };
  });
  document.querySelectorAll('#pauseAssist .chip').forEach(ch => {
    ch.onclick = () => {
      settings.assist = +ch.dataset.a; saveSettings(settings);
      if (flight) {
        flight.st.assist = settings.assist;
        toast(['飞行辅助已关闭（纯气动）', '飞行辅助：标准', '飞行辅助：强'][settings.assist]);
      }
      renderPauseSettings();
    };
  });
  $('pauseGauges').onchange = (e) => { settings.showGauges = e.target.checked; saveSettings(settings); };
  $('pauseSound').onchange = (e) => {
    settings.sound = e.target.checked; saveSettings(settings);
    audio.set({ sound: settings.sound, volume: settings.volume });
  };
  if ($('pauseVolume')) $('pauseVolume').addEventListener('input', (e) => {
    settings.volume = Number(e.target.value) / 100;
    saveSettings(settings);
    audio.set({ volume: settings.volume });
    if ($('pauseVolVal')) $('pauseVolVal').textContent = Math.round(settings.volume * 100) + '%';
  });
  $('btnResume').onclick = () => togglePause(false);
  $('btnRestart').onclick = () => { togglePause(false); startFlight(); };
  $('btnQuit').onclick = () => { togglePause(false); cleanupFlight(); show('menu'); };
  $('btnQuitSave').onclick = () => {
    togglePause(false);
    endFlight(flight.st.onGround && flight.st.derived.gsKt < 0.5 && flight.st.stats.wasAirborne);
  };
  // 自由视角：画布拖动/缩放
  const gl = $('gl');
  const pointers = new Map();
  gl.addEventListener('pointerdown', (e) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  gl.addEventListener('pointermove', (e) => {
    if (!flight || flight.camMode !== 2 || !pointers.has(e.pointerId)) return;
    const p = pointers.get(e.pointerId);
    if (pointers.size === 1) {
      flight.orbit.yaw -= (e.clientX - p.x) / (stageScale || 1) * 0.008;
      flight.orbit.pitch = Math.max(-0.1, Math.min(1.2, flight.orbit.pitch + (e.clientY - p.y) / (stageScale || 1) * 0.006));
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (flight._pinchD) flight.orbit.dist = Math.max(8, Math.min(220, flight.orbit.dist * (flight._pinchD / d)));
      flight._pinchD = d;
    }
  });
  const endP = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2 && flight) flight._pinchD = null; };
  gl.addEventListener('pointerup', endP);
  gl.addEventListener('pointercancel', endP);
  gl.addEventListener('wheel', (e) => {
    if (flight && flight.camMode === 2) flight.orbit.dist = Math.max(8, Math.min(220, flight.orbit.dist + e.deltaY * 0.05));
  }, { passive: true });
}

function updateSysBtns() {
  if (!flight) return;
  const st = flight.st;
  $('btnEngine').innerHTML = st.eng.on ? '关闭<br>发动机' : '启动<br>发动机';
  $('btnEngine').classList.toggle('on', st.eng.on);
  $('flapState').textContent = flapLabel(st.ac, st.flapTarget);
  $('gearState').textContent = st.ac.gearFixed ? '固定' : (st.gearPos > 0.9 ? 'DOWN' : st.gearPos < 0.1 ? 'UP' : '···');
  $('btnBrake').classList.toggle('on', st.parkBrake);
  const brk = $('brkState');
  if (brk) brk.textContent = st.parkBrake ? '驻车' : '松';
  // V5.1：扰流板 / 舱门 / 配平 / 发动机状态回显
  const sp = $('spdState');
  if (sp) sp.textContent = st.spoilerArmed ? '预位' : '收';
  if ($('btnSpoiler')) $('btnSpoiler').classList.toggle('on', !!st.spoilerArmed);
  const dr = $('doorState');
  if (dr) dr.textContent = doorLabel(flight.door);
  if ($('btnDoor')) $('btnDoor').classList.toggle('on', !!flight.door && flight.door.target > 0.5);
  const tr = $('trimState');
  if (tr) tr.textContent = `${(st.trim || 0) > 0 ? '+' : ''}${st.trim || 0}`;
  updateEngState();
}
function updateEngState() {
  if (!flight) return;
  const st = flight.st, el = $('engState');
  if (!el) return;
  const d = st.derived || {};
  const n1 = d.n1 != null ? Math.round(d.n1) : 0;
  const fuel = Math.round(st.eng.fuelKg);
  el.innerHTML = `N1 ${n1}% · 燃油 ${fuel} kg` +
    (st.eng.on ? '' : ' · <span style="color:#ffb' + '366">已关车</span>') +
    (st.eng.failed ? ' · <span style="color:#ff6b5e">故障</span>' : '') +
    (flight.revOn ? ' · <span style="color:#ffd75e">反推</span>' : '');
}
function renderNavDrawer() {
  const el = $('navDrawer');
  if (!el) return;
  if (!flight) { el.textContent = '未开始飞行'; return; }
  const st = flight.st, nav = st.nav, plan = st.plan;
  const km = v => (v == null ? '—' : (v > 100 ? Math.round(v) : v.toFixed(1)) + ' km');
  if (!plan) {
    el.innerHTML = `当前位置：<b>${st.ap.icao}</b> 跑道 ${st.rwy.id}<br>` +
      `阶段：<b>${st.phase}</b>　巡航高度：—<br>` +
      `提示：在「自定义飞行」里选目的地后才有航路、剩余距离和 ETA。`;
    return;
  }
  el.innerHTML =
    `出发 <b>${plan.origin.icao}</b> → 目的 <b>${plan.destAp ? plan.destAp.icao : plan.dest}</b><br>` +
    `当前航点 <b>${nav ? (nav.nextName || '—') : '—'}</b>　下一航点 <b>${nav ? (nav.afterName || '—') : '—'}</b><br>` +
    `到下一航点 <b>${nav ? km(nav.toNextKm) : '—'}</b>　剩余 <b>${nav ? km(nav.remainKm) : '—'}</b><br>` +
    `ETA <b>${nav && nav.etaLocal ? nav.etaLocal : '—'}</b>　阶段 <b>${st.phase}</b><br>` +
    `巡航高度 <b>${Math.round((plan.cruiseAltFt || 0)).toLocaleString()} ft</b>　计划耗油 <b>${Math.round(plan.fuel.fuelKg || 0)} kg</b>`;
}

let toastTimer = 0;
function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

const camV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpM = new THREE.Matrix4();
const UP_AXIS = new THREE.Vector3(0, 1, 0);
function loop(ts) {
  if (!flight) return;
  flight.raf = requestAnimationFrame(loop);
  const now = performance.now();
  // rawDt：真实帧间隔（上限 0.25 s，防切换后台回来后一次跳太远）；视觉平滑仍用 dtReal（上限 0.05 s）
  const rawDt = Math.min(0.5, flight.lastTs ? (now - flight.lastTs) / 1000 : 0.016);
  const dtReal = Math.min(0.05, rawDt);
  flight._dtMs = rawDt * 1000;
  flight._fps = (flight._fps ? flight._fps * 0.9 + (1 / Math.max(rawDt, 1e-3)) * 0.1 : 1 / Math.max(rawDt, 1e-3));
  // 自适应渲染分辨率：持续掉帧就降 DPR（不改地形/飞机细节），回落稳定后再慢慢升回
  if (renderer && flight._fps && !flight.paused) {
    flight._qT = (flight._qT || 0) + dtReal;
    if (flight._qT > 1.5) {
      flight._qT = 0;
      const cur = renderer.getPixelRatio();
      const base = flight.baseDpr || 1;
      if (flight._fps < 42 && cur > 0.72) {
        renderer.setPixelRatio(Math.max(0.72, cur * 0.85));
        resize();
        flight._dprDrops = (flight._dprDrops || 0) + 1;
      } else if (flight._fps > 57 && cur < base - 0.01) {
        renderer.setPixelRatio(Math.min(base, cur * 1.1));
        resize();
      }
    }
  }
  flight.lastTs = now;
  const st = flight.st;
  if (!flight.paused && !flight.over) {
    const ctl = flight.input.update(dtReal);
    // V4.0 自动驾驶：飞行员大幅操纵立即断开 AP（真机式人工优先）
    // V5.1：人工大操纵才断开（阈值 0.55）。旧值 0.35 在手机上手指轻碰就会把 AP
    // 踢掉，这是玩家反馈"AP 按下去就没了"的根因之一。
    if (flight.ap && flight.ap.on && !flight.st.onGround &&
        (Math.abs(ctl.elevator) > 0.55 || Math.abs(ctl.aileron) > 0.55)) {
      disconnectAutopilot(flight.ap);
      toast('自动驾驶已断开（人工操纵优先）', 2200);
      syncApBtns();
    }
    if (flight.ap) stepAutopilot(flight.ap, st, ctl, dtReal);
    ctl.reverse = flight.revOn;
    // 渲染插值快照（步进前状态）
    flight.prevSnap = { x: st.pos.x, y: st.pos.y, z: st.pos.z, pitch: st.pitch, roll: st.roll, heading: st.heading };
    // 物理以固定 1/60 步长推进（内部再细分子步）
    // 用真实帧间隔补步：慢设备上宁可多算几步物理，也不能让飞机变慢动作
    flight.acc = (flight.acc || 0) + rawDt * (flight.simRate || 1);
    let n = 0;
    const maxSteps = 30 * (flight.simRate || 1);
    while (flight.acc >= 1 / 60 && n < maxSteps) { stepFlight(st, ctl, 1 / 60); flight.acc -= 1 / 60; n++; }
    if (n === maxSteps) flight.acc = 0;
    // 驻车刹车未松时推油门，飞机不会动：必须给出明确提示，否则玩家会以为"油门失灵/飞机卡住"
    const gsNow = st.derived.gsKt || 0;
    if (st.parkBrake && st.onGround && gsNow < 2 && ctl.throttle > 0.25) {
      if (!st._brakeHintAt) st._brakeHintAt = performance.now();
      if (performance.now() - st._brakeHintAt > 2500 && !st._brakeHinted) {
        st._brakeHinted = true;
        toast('驻车刹车还拉着：点一下"刹车（驻车）"松开，飞机才能滑动', 4200);
        const bb = $('btnBrake');
        if (bb) { bb.classList.add('pulse'); setTimeout(() => bb.classList.remove('pulse'), 4000); }
      }
    } else { st._brakeHintAt = 0; if (!st.parkBrake) st._brakeHinted = false; }
  }
  const d = st.derived;
  // V5.1：客舱门状态机（与物理帧率解耦，用真实帧间隔推进）
  // 舱门是动画不是物理：用真实帧间隔（上限 0.5 s），低帧率设备也能按时开完
  if (flight.door) stepDoor(flight.door, st, Math.min(0.5, rawDt));
  d.doorPos = flight.door ? flight.door.pos : 0;
  // 视觉量：襟翼角度（CONF 档位映射到角度）、减速板、起落架机械
  // CONF 机型：按襟翼实际位置（档位浮点值）在角度表里线性插值，
  // 收放过程中翼面平滑转动，而不是跳到下一档角度（V3.0 修复）
  if (st.ac.flapMode === 'conf') {
    const table = [0, 10, 15, 22, 35];
    const p = Math.min(4, Math.max(0, st.flapPos || 0));
    const i0 = Math.floor(p), i1 = Math.min(4, i0 + 1);
    d.flapDegree = table[i0] + (table[i1] - table[i0]) * (p - i0);
  } else {
    d.flapDegree = d.flapDeg || 0;
  }
  const tdRecent = !!(st.stats.touchdown && (st.stats.totalTime - (st.stats.touchdownAt || 0)) < 3);
  st._tdRecent = tdRecent;
  d.speedbrake = !!(st.onGround && (flight.input.ctl.brake || flight.input.brakeTouch || st.parkBrake || tdRecent) && (st.spoilerArmed !== false));
  // V4.0 渲染插值：物理 60 Hz 与显示刷新率（90/120 Hz）解耦，姿态/位置在
  // 相邻两个物理状态间平滑过渡，消除高刷屏上的阶梯感（抽搐来源之一）。
  const snap = flight.prevSnap;
  let savedState = null;
  if (snap && !flight.paused && !flight.over) {
    const alpha = Math.min(1, Math.max(0, (flight.acc || 0) / (1 / 60)));
    if (alpha < 1) {
      savedState = { x: st.pos.x, y: st.pos.y, z: st.pos.z, pitch: st.pitch, roll: st.roll, heading: st.heading };
      const L = (a, b) => a + (b - a) * alpha;
      st.pos.x = L(snap.x, st.pos.x); st.pos.y = L(snap.y, st.pos.y); st.pos.z = L(snap.z, st.pos.z);
      st.pitch = L(snap.pitch, st.pitch); st.roll = L(snap.roll, st.roll);
      let dh = st.heading - snap.heading;
      while (dh > 180) dh -= 360; while (dh < -180) dh += 360;
      st.heading = snap.heading + dh * alpha;
    }
  }
  const { f, r, u } = getBasis(st);
  const grp = flight.built.group;
  const gearH = grp.userData.gearHeight;
  // 机体原点在机身中心线，轮胎底在 -gearH：按物理 pos.y（轮线离地高度）对齐，
  // 再把悬架压缩量抬回去，避免"落地瞬间整机突然下沉/穿地"。
  const renderY = st.pos.y + gearH - Math.min(0.22, (d.gearComp || 0) * 0.22) * (st.onGround ? 1 : 0);
  // FDM 状态是跑道局部系；渲染位置须按跑道航向旋到世界系（与机场组同变换），
  // 否则航向非正北时飞机模型会偏离跑道（偏离量随离原点距离增大）。
  grp.position.set(st.pos.x, renderY, st.pos.z)
    .applyAxisAngle(UP_AXIS, -st.rwy.headingDeg * Math.PI / 180);
  const negF = { x: -f.x, y: -f.y, z: -f.z };
  tmpM.makeBasis(new THREE.Vector3(r.x, r.y, r.z), new THREE.Vector3(u.x, u.y, u.z), new THREE.Vector3(negF.x, negF.y, negF.z));
  grp.quaternion.setFromRotationMatrix(tmpM);
  if (savedState) {   // 恢复真实物理状态（插值只影响这一帧的渲染变换）
    st.pos.x = savedState.x; st.pos.y = savedState.y; st.pos.z = savedState.z;
    st.pitch = savedState.pitch; st.roll = savedState.roll; st.heading = savedState.heading;
  }
  // V2.1：可动部件统一由 animateAircraft 驱动（襟翼/副翼/升降舵/方向舵/扰流板/
  // 起落架收放与舱门/轮胎滚动/风扇/螺旋桨），全部读同一个飞行状态
  const parts = flight.built.parts;
  animateAircraft(parts, st, d, dtReal);
  if (flight.cockpit && flight.camMode === 0) {
    flight.cockpit.update(d, st, now, flight.input.ctl);
  }
  // 相机
  const farPlane = (flight.world && flight.world.farPlane) || 42000;
  const cam = flight.cam || (flight.cam = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.35, farPlane));
  if (Math.abs(cam.far - farPlane) > 1) { cam.far = farPlane; cam.updateProjectionMatrix(); }
  const acPos = grp.position;
  // 平滑用：位置向量 + 观察目标，统一做阻尼插值，任何切换都不会"跳"一下
  if (!flight.camPos) flight.camPos = new THREE.Vector3();
  if (!flight.camLook) flight.camLook = new THREE.Vector3();
  const smooth = 1 - Math.exp(-dtReal * (flight.camMode === 0 ? 40 : 6));
  let wantPos = camV, wantLook = tmpV2;
  if (flight.camMode === 0) {
    // 驾驶舱：机长座椅眼位（坐舱内部模型给出，取不到时退回机体定义）
    const eye = (flight.cockpit && flight.cockpit.eye) || grp.userData.eye;
    const ex = acPos.x + r.x * eye.x + u.x * eye.y - f.x * eye.z;
    const ey = acPos.y + r.y * eye.x + u.y * eye.y - f.y * eye.z;
    const ez = acPos.z + r.z * eye.x + u.z * eye.y - f.z * eye.z;
    wantPos.set(ex, ey, ez);
    // 视线：机头方向略下压（V4.0 加大下压角，地面时能看到前方跑道）
    // V5.1：叠加玩家拖动/按钮产生的 look 偏移（绕机体上轴 yaw、绕右翼轴 pitch），
    // 这样就可以在驾驶舱里自然转头看侧窗与顶板，且松手不回弹。
    // 基础下压（V5.2.0 r20 视角真实化）：3.9→3.5，即沿机体纵轴下压 5.0°
    // （atan(3.5/40)），相当于飞行员注视前方近处跑道面的自然视线（A320 眼高
    // 4.56 m 注视约 52 m 前方道面 ≈ 5.0°；C172 眼高 2.03 m 注视约 23 m ≈ 5.0°）。
    // 眼位按设计眼位改正后，旧的大下压补偿不再需要；look 偏移仍叠加在此基准上。
    wantLook.set(ex + f.x * 40 - u.x * 3.5, ey + f.y * 40 - u.y * 3.5, ez + f.z * 40 - u.z * 3.5);
    const lk = flight.look || { yaw: 0, pitch: 0 };
    if (lk.yaw || lk.pitch) {
      const dv = new THREE.Vector3(wantLook.x - ex, wantLook.y - ey, wantLook.z - ez);
      dv.applyAxisAngle(new THREE.Vector3(u.x, u.y, u.z), -lk.yaw);
      dv.applyAxisAngle(new THREE.Vector3(r.x, r.y, r.z), lk.pitch);
      wantLook.set(ex + dv.x, ey + dv.y, ez + dv.z);
    }
    cam.up.set(u.x, u.y, u.z);
    // 垂直视场固定 60°（V5.2.0 r20）：旧版 62° 起、随俯仰放大到 72° 会改变座舱
    // 构件在画面中的角尺寸占比，与真机座舱照片的目视比例对不上，故改固定值。
    cam.fov = 60;
  } else if (flight.camMode === 1) {
    const dist = st.ac.lengthM * 0.85 + 8;
    wantPos.set(acPos.x - f.x * dist + u.x * dist * 0.26,
      Math.max(acPos.y - f.y * dist + u.y * dist * 0.26, 1.4),
      acPos.z - f.z * dist + u.z * dist * 0.26);
    wantLook.set(acPos.x + f.x * 22, acPos.y + f.y * 22, acPos.z + f.z * 22);
    cam.up.set(0, 1, 0);
    cam.fov = 60;
  } else if (flight.camMode === 2) {
    // 侧面平视（看起落架与机翼动作）
    const dist = st.ac.lengthM * 1.02 + 7;
    wantPos.set(acPos.x + r.x * dist - f.x * dist * 0.12,
      Math.max(acPos.y + 2.2, 2.0), acPos.z + r.z * dist - f.z * dist * 0.12);
    wantLook.set(acPos.x, acPos.y + 0.4, acPos.z);
    cam.up.set(0, 1, 0);
    cam.fov = 50;
  } else if (flight.camMode === 3) {
    // 尾部跟踪
    const dist = st.ac.lengthM * 0.75 + 9;
    wantPos.set(acPos.x - f.x * dist + u.x * dist * 0.55,
      Math.max(acPos.y + dist * 0.55, 1.5), acPos.z - f.z * dist + u.z * dist * 0.55);
    wantLook.set(acPos.x, acPos.y, acPos.z);
    cam.up.set(0, 1, 0);
    cam.fov = 58;
  } else if (flight.camMode === 4) {
    // 正前方：从机头前方回看飞机（检查机头轮廓、风挡、起落架放下形态）
    const dist = st.ac.lengthM * 0.95 + 10;
    wantPos.set(acPos.x + f.x * dist + u.x * 2.2,
      Math.max(acPos.y + f.y * dist + u.y * 2.2, 1.6), acPos.z + f.z * dist + u.z * 2.2);
    wantLook.set(acPos.x, acPos.y + 1.2, acPos.z);
    cam.up.set(0, 1, 0);
    cam.fov = 52;
  } else {
    const o = flight.orbit;
    wantPos.set(acPos.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist,
      Math.max(acPos.y + Math.sin(o.pitch) * o.dist, 0.9),
      acPos.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
    wantLook.set(acPos.x, acPos.y, acPos.z);
    cam.up.set(0, 1, 0);
    cam.fov = 62;
  }
  // 阻尼插值（驾驶舱视角响应快，外部视角跟随柔和），避免逐帧突变造成的抖动
  if (!flight._camInit) { flight.camPos.copy(wantPos); flight.camLook.copy(wantLook); flight._camInit = true; }
  flight.camPos.lerp(wantPos, flight.camMode === 0 ? 1 : smooth);
  flight.camLook.lerp(wantLook, flight.camMode === 0 ? 1 : smooth);
  cam.position.copy(flight.camPos);
  cam.lookAt(flight.camLook);
  if (cam.fov !== flight._fov) { flight._fov = cam.fov; cam.updateProjectionMatrix(); }
  // 音效（发动机跟随转速/油门，接地触发撞击声）
  if (!flight.paused) audio.update(st.ac, {
    engineRunning: d.engineRunning, rpm: d.rpm, n1: d.n1, stalled: d.stalled,
    gearWarn: gearWarnCheck(st), fuelLow: d.fuelLow,
    throttle: flight.input.ctl.throttle,
    gearTarget: st.gearTarget, ias: d.iasKt, gsKt: d.gsKt,
    altAgl: d.altAglM, vsMs: d.vsMs,
    onGround: st.onGround, brake: !!(flight.input.ctl.brake || flight.input.brakeTouch),
    reverse: !!st.reverse, flapTarget: st.flapTarget,
  }, dtReal);
  if (st.onGround && flight.wasOnGround === false && st.stats.touchdown) {
    audio.touchdown(st.stats.touchdown.sinkMs);
  }
  flight.wasOnGround = st.onGround;
  flight.world.update(dtReal, acPos);
  if (renderer) renderer.render(flight.world.scene, cam);
  else if (ctx2d) draw2D(st, d, dtReal);


  // HUD（约 8Hz）：derived 未就绪时整段跳过，屏幕上不会出现 NaN
  if (now - flight.lastHud > 120 && derivedReady(d)) {
    flight.lastHud = now;
    const metric = settings.units === 'metric';
    const hdg = String(Math.round(finite(d.heading))).padStart(3, '0');
    const spd = metric ? d.iasKt * 1.852 : d.iasKt;
    const alt = metric ? d.altFt * 0.3048 : d.altFt;
    const vs = metric ? d.vsFpm * 0.00508 : d.vsFpm;
    $('hudLeft').innerHTML =
      `空速 <b>${Math.round(finite(spd))}</b> ${metric ? 'km/h' : 'kt'}<br>高度 <b>${Math.round(finite(alt))}</b> ${metric ? 'm' : 'ft'}<br>航向 <b>${hdg}°</b> · 升降 <b>${vs >= 0 ? '+' : ''}${Math.round(finite(vs))}</b> ${metric ? 'm/s' : 'fpm'}<br>阶段 <b>${d.phaseLabel || '停机'}</b>`;
    $('hudRight').innerHTML =
      `${st.ac.short} · ${st.ap.icao} ${st.rwy.id}<br>燃油 <b>${Math.round(finite(d.fuelKg))}</b> kg · ${st.wx.name}<br>${st.onGround ? '地面' : '空中'} · ${d.engineRunning ? '发动机运转' : '发动机停车'}`;
    // V4.0：导航信息条（航班模式）+ AP 状态
    const navEl = $('hudNav');
    if (st.nav && st.plan) {
      const ap = flight.ap;
      const apTxt = ap && ap.on
        ? `<br><span class="ap-on">AP</span> ${ap.lnav ? 'LNAV ' : ''}${ap.hdg ? `HDG ${String(Math.round(ap.tgtHdgDeg)).padStart(3, '0')} ` : ''}${ap.alt ? `ALT ${Math.round(ap.tgtAltM * 3.28084)} ft ` : ''}${ap.vs ? `VS ${ap.tgtVsFpm > 0 ? '+' : ''}${ap.tgtVsFpm} ` : ''}${ap.spd ? `SPD ${ap.tgtSpdKt} kt` : ''}`
        : '';
      const vn = st.vnav;
      const vnTxt = !vn ? '' : (vn.phase === 'DESCENT'
        ? ` · VNAV <b>${vn.cmdVsFpm} fpm</b>${vn.active ? '' : '（剖面不可行）'}`
        : ` · TOD <b>${Math.max(0, Math.round(vn.distToTodNm * 1.852))} km</b>`);
      navEl.innerHTML = `✈ <b>${st.plan.depIcao} → ${st.plan.destIcao}</b> · 下一航点 <b>${st.nav.nextName}</b> ${st.nav.distNextKm} km · 剩余 <b>${st.nav.distRemainKm} km</b> · ETA <b>${st.nav.etaMin} min</b>${vnTxt} · 目的地天气 ${st.wx.name}${apTxt}`;
      navEl.classList.remove('hidden');
    } else if (flight.ap && flight.ap.on) {
      const ap = flight.ap;
      navEl.innerHTML = `<span class="ap-on">AP</span> ${ap.hdg ? `HDG ${String(Math.round(ap.tgtHdgDeg)).padStart(3, '0')} ` : ''}${ap.alt ? `ALT ${Math.round(ap.tgtAltM * 3.28084)} ft ` : ''}${ap.vs ? `VS ${ap.tgtVsFpm > 0 ? '+' : ''}${ap.tgtVsFpm} ` : ''}${ap.spd ? `SPD ${ap.tgtSpdKt} kt` : ''}`;
      navEl.classList.remove('hidden');
    } else navEl.classList.add('hidden');
    // 驾驶舱视角：3D 显示屏已经取代悬浮仪表条，不再重复绘制（也省一次 canvas 重绘）
    const gaugeOn = settings.showGauges && flight.camMode !== 0;
    if (gaugeOn) drawInstruments($('gauges'), d, st.ac, flight.input.ctl, gearWarnCheck(st), settings.units);
    $('gauges').style.display = gaugeOn ? '' : 'none';
    updateSysBtns();
    updateDebugPanel();
    // 警告
    const warn = $('warnBanner');
    const overspeed = !st.onGround && d.iasKt > st.ac.vneKt;
    if (d.stalled) { warn.textContent = '⚠ 失速 STALL'; warn.classList.remove('hidden'); }
    else if (gearWarnCheck(st)) { warn.textContent = '⚠ 起落架未放下'; warn.classList.remove('hidden'); }
    else if (d.alphaHigh) { warn.textContent = `⚠ 迎角偏大 ${Math.round(d.alphaDeg)}°（临界 ${Math.round(d.alphaCrit)}°）`; warn.classList.remove('hidden'); }
    else if (d.excessLoad) { warn.textContent = `⚠ 过载超限 ${d.maxLoadFactor.toFixed(1)} g（限制 ${d.loadLimit} g）`; warn.classList.remove('hidden'); }
    else if (d.vfeOver) { warn.textContent = `⚠ 襟翼超速 ${Math.round(d.iasKt)} kt（当前档位限制 ${Math.round(d.vfeKt)} kt）`; warn.classList.remove('hidden'); }
    else if (overspeed) { warn.textContent = `⚠ 超速 ${Math.round(d.iasKt)} kt（限制 ${st.ac.vneKt} kt）`; warn.classList.remove('hidden'); }
    else warn.classList.add('hidden');
    // 阶段提示：只在进入时弹一次，避免每帧刷屏
    const tf = flight.toastFlags;
    if (d.phase === 'takeoff' && !st.stats.vrCallout && d.iasKt >= d.vrKt) {
      st.stats.vrCallout = true;
      toast(`达到抬轮速度 VR ${Math.round(d.vrKt)} kt —— 轻带杆离地`, 3000);
    }
    if (d.phase === 'liftoff' && !st.ac.gearFixed && st.gearPos > 0.9 && (d.altAglM || 0) > 80 && !tf.gearUp) {
      tf.gearUp = true; toast('离地 80 m 以上：可以收起落架（G）', 3200);
    }
    if (d.phase === 'approach' && !st.stats.vrefCallout) {
      st.stats.vrefCallout = true;
      toast(`进近：保持 Vref ${st.ac.vrefKt} kt，下降率约 ${Math.round(st.ac.vrefKt * 0.514444 * 0.035 * 196.85)} fpm`, 3600);
    }
    if (d.phase === 'flare' && !st.stats.flareCallout) {
      st.stats.flareCallout = true; toast('拉平：收油门，轻带杆，视线看跑道头', 3000);
    }
    if (d.fuelLow && !tf.fuel) { tf.fuel = true; toast('⚠ 燃油不足（低于 15%）'); }
    if (st.eng.flameout && !tf.flame) { tf.flame = true; toast('⚠ 燃油耗尽，发动机停车！'); }
    // 结束条件
    const canFinish = st.stats.wasAirborne && st.onGround && d.gsKt < 0.5 && !flight.over;
    $('btnFinish').classList.toggle('hidden', !canFinish);
    if (st.crashed && !flight.over) {
      flight.over = true;
      toast('💥 ' + st.crashReason, 3000);
      setTimeout(() => endFlight(false), 1700);
    }
  }
}
const finite = (v, dflt = 0) => (Number.isFinite(v) ? v : dflt);
// 阶段用时摘要（只列有意义的分段，避免报告里塞一堆 0 秒）
function phaseSummary(s) {
  const T = s.phaseTimes || {};
  const names = [['takeoff', '起飞滑跑'], ['liftoff', '离地爬升'], ['climb', '爬升'],
    ['cruise', '巡航'], ['descent', '下降'], ['approach', '进近'], ['flare', '拉平'],
    ['rollout', '着陆滑跑']];
  const sec = (v) => (v >= 60 ? `${Math.floor(v / 60)}分${Math.round(v % 60)}秒` : `${Math.round(v)}秒`);
  const parts = names.filter(([k]) => (T[k] || 0) >= 1).map(([k, l]) => `${l} ${sec(T[k])}`);
  return parts.length ? parts.join(' · ') : '未分段（未离地或未机动）';
}
function derivedReady(d) {
  return !!d && Number.isFinite(d.iasKt) && Number.isFinite(d.altFt) && Number.isFinite(d.heading);
}
function gearWarnCheck(st) {
  return !st.ac.gearFixed && !st.onGround && st.gearPos < 0.9 && (st.derived.altAglM || 0) < 260 && st.derived.vsMs < 0.5;
}

function endFlight(stopped) {
  if (!flight) { show('results'); return; }
  const st = flight.st;
  if (flight.saved) { cleanupFlight(); show('results'); return; }
  flight.saved = true;
  flight.over = true;
  try {
    const result = scoreFlight(st, stopped);
    try { saveRecord(buildRecord(st, result)); } catch (e) { console.warn('记录保存失败', e); }
    const s = st.stats, td = s.touchdown;
    const success = !!result.success && !st.crashed;
    $('resultTitle').textContent = st.crashed ? '💥 坠毁' : success ? '🛬 着陆成功' : '飞行结束（未完成完整着陆）';
    $('resultScore').textContent = String(result.score);
    $('resultGrade').textContent = result.grade;
    const row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
    const mmss = (sec) => `${Math.floor(finite(sec) / 60)}分${Math.round(finite(sec) % 60)}秒`;
    $('resultStats').innerHTML =
      (st.plan ? row('航班', `${st.plan.depIcao} → ${st.plan.destIcao}（计划 ${st.plan.distanceKm} km / ${st.plan.eteMin} 分钟）`) +
        row('航班完成', s.arrived ? `✓ 已到达目的地 ${st.plan.destIcao}` : '未到达目的地') : '') +
      row('飞机 / 机场', `${st.ac.name} · ${st.ap.name} ${st.rwy.id} 跑道`) +
      row('飞行时间', mmss(s.totalTime) + `（空中 ${mmss(s.airborneTime)}）`) +
      row('最大高度', `${Math.round(finite(s.maxAltMsl))} m / ${Math.round(finite(s.maxAltMsl) * 3.28084)} ft`) +
      row('最大速度', `${Math.round(finite(s.maxSpeedKt))} kt / ${Math.round(finite(s.maxSpeedKt) * 1.852)} km/h`) +
      row('飞行距离', `${(finite(s.distanceM) / 1000).toFixed(1)} km`) +
      row('剩余燃油', `${Math.round(finite(st.eng.fuelKg))} kg（初始 ${Math.round(finite(st.eng.fuelCapKg) * cfg.fuelFrac)} kg）`) +
      (td
        ? row('着陆速度', `${Math.round(finite(td.speedKt))} kt（参考 ${st.ac.vrefKt} kt）`) +
          row('接地垂直速度', `${finite(td.sinkMs).toFixed(1)} m/s（${Math.round(finite(td.sinkMs) * 196.85)} fpm）`) +
          row('中心线偏差', `${Math.round(finite(td.latDevM))} m（跑道半宽 ${st.rwy.widthM / 2} m）`)
        : row('接地数据', '本次未接地')) +
      row('起飞状态', s.wasAirborne
        ? `已离地（离地速度 ${Math.round(finite(s.takeoffSpeedKt))} kt${st.perf ? ' / VR ' + Math.round(st.perf.vr) + ' kt' : ''}）`
        : '未离地') +
      row('起飞滑跑距离', `${Math.round(finite(s.takeoffRollDistanceM))} m（手册参考 ${st.ac.takeoffRollM} m）`) +
      row('最大爬升率', `${Math.round(finite(s.maxClimbFpm))} fpm`) +
      (td ? row('着陆滑跑距离', `${Math.round(finite(s.landingRollDistanceM))} m（手册参考 ${st.ac.landingRollM || '—'} m）`) : '') +
      row('阶段用时', phaseSummary(s)) +
      row('最大法向过载', `${finite(s.maxLoadFactor).toFixed(1)} g（限制 ${st.ac.loadLimit || 2.5} g）`) +
      (td ? row('着陆过载', `${finite(td.nz).toFixed(1)} g`) : '') +
      row('着陆是否成功', st.crashed ? '否（' + (st.crashReason || '坠毁') + '）' : success ? '是' : '否（未停稳或未完成着陆）') +
      row('异常事件数', String(finite(s.events.length)));
    const items = result.items && result.items.length ? result.items : [{ label: '无扣分项', delta: 0 }];
    $('resultItems').innerHTML = items.map(i =>
      `<div>${finite(i.delta) < 0 ? '−' + Math.abs(Math.round(finite(i.delta))) + ' 分 · ' : (i.delta === 0 ? '· ' : '')}${i.label}${i.note ? '（' + i.note + '）' : ''}</div>`).join('');
    $('resultEvents').innerHTML = s.events.length
      ? s.events.map(e => `<div>${Math.floor(finite(e.t) / 60)}:${String(Math.floor(finite(e.t) % 60)).padStart(2, '0')} · ${e.text}</div>`).join('')
      : '<div>无异常事件（全程无失速、无重着陆、无超速）</div>';
  } catch (err) {
    console.error(err);
    $('resultTitle').textContent = '结算报告生成异常';
    $('resultStats').innerHTML = `<div class="row"><span>错误</span><b>${(err && err.message) || err}</b></div>`;
  } finally {
    cleanupFlight();
    show('results');           // 无论结算过程是否出错，都必须显示结算页，绝不留在黑屏飞行画面
  }
}

$('btnAgain').onclick = () => startFlight();
$('btnToMenu').onclick = () => show('menu');

function resize() {
  const vw = innerWidth, vh = innerHeight;
  const portrait = vh > vw;                 // 竖屏：不旋转画面，用竖屏专用排版
  const fl = $('flight');
  if (!fl) return;
  if (portrait) {
    // 竖屏：铺满视口，按 vw/vh 排布（CSS 的 #flight.portraitUI）
    fl.classList.add('portraitUI');
    fl.style.width = '100%';
    fl.style.height = '100%';
    fl.style.left = '0';
    fl.style.top = '0';
    fl.style.transform = 'none';
    stageScale = 1;
    if (renderer) {
      renderer.setSize(vw, vh, false);
    } else if (ctx2d) {
      const cv = $('gl'); cv.width = Math.round(vw); cv.height = Math.round(vh);
    }
    if (flight && flight.cam) { flight.cam.aspect = vw / vh; flight.cam.updateProjectionMatrix(); }
  } else {
    // 横屏：固定 960×540 设计空间整体缩放（含少量留边，保证仪表不被拉变形）
    fl.classList.remove('portraitUI');
    const s = Math.min(vw / STAGE_W, vh / STAGE_H);
    stageScale = s;
    fl.style.width = STAGE_W + 'px';
    fl.style.height = STAGE_H + 'px';
    fl.style.left = '50%';
    fl.style.top = '50%';
    fl.style.transform = `translate(-50%, -50%) scale(${s})`;
    if (renderer) renderer.setSize(STAGE_W, STAGE_H, false);
    else if (ctx2d) { const cv = $('gl'); cv.width = STAGE_W; cv.height = STAGE_H; }
    if (flight && flight.cam) { flight.cam.aspect = STAGE_W / STAGE_H; flight.cam.updateProjectionMatrix(); }
  }
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
document.addEventListener('fullscreenchange', () => setTimeout(resize, 200));
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => { if (screen === 'flight') e.preventDefault(); });

renderCustom();
renderSettings();
show('menu');

// 调试接口（只暴露状态与几个入口，便于浏览器自动化与自助排障）
window.__HFS = {
  get flight() { return flight; },
  get cfg() { return cfg; },
  get settings() { return settings; },
  get audio() { return audio; },
  get renderer() { return renderer; },
  start: () => startFlight(),
  jumpToPhase: (k) => jumpToPhase(k),
  applyFailures: (t, lv) => { if (!flight) return []; cfg.failType = t; cfg.failLevel = lv; const n = applyFailures(flight.st); syncApBtns(); return n; },
  end: () => {
    const st = flight && flight.st;
    endFlight(!!(st && st.stats.wasAirborne && st.onGround && st.derived && st.derived.gsKt < 0.5));
  },
};

// V4.0：自动驾驶面板状态同步（接通模式高亮 + 目标值标签）
function syncApBtns() {
  if (!flight || !flight.ap) return;
  const ap = flight.ap;
  const set = (id, on) => { const b = $(id); if (b) b.classList.toggle('on', !!on); };
  set('apMaster', ap.on);
  set('apHdg', ap.on && ap.hdg);
  set('apAlt', ap.on && ap.alt);
  set('apVs', ap.on && ap.vs);
  set('apSpd', ap.on && ap.spd);
  set('apLnav', ap.on && ap.lnav);
  set('apApp', ap.app);
  set('apLoc', ap.loc);
  set('apGs', ap.gs);
  const panel = $('dgAp');
  if (panel) panel.classList.toggle('ap-modes-off', !ap.on);
  const t = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  t('apHdgVal', ap.hdg ? String(Math.round(ap.tgtHdgDeg) % 360).padStart(3, '0') : '---');
  t('apAltVal', ap.alt ? `${Math.round(ap.tgtAltM * 3.28084)}` : '---');
  t('apVsVal', ap.vs ? `${ap.tgtVsFpm > 0 ? '+' : ''}${ap.tgtVsFpm}` : '0');
  t('apSpdVal', ap.spd ? `${ap.tgtSpdKt}` : '---');
  const m = $('apMaster');
  if (m) {
    m.classList.toggle('on', ap.on);
    m.textContent = ap.on ? (ap.armed ? 'AP 预位' : 'AP 接通') : 'AP';
  }
}
