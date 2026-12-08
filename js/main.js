// HENG FLIGHT SIMULATOR — 主程序：界面流程 + 飞行会话 + 渲染循环
import * as THREE from '../lib/three.module.min.js';
import { AIRCRAFT, getAircraft } from './data/aircraft.js';
import { AIRPORTS, getAirport } from './data/airports.js';
import { WEATHER_PRESETS, TIME_PRESETS, getWeather } from './sim/weather.js';
import { createFlight, stepFlight, getBasis } from './sim/fdm.js';
import { startEngine, stopEngine } from './sim/engine.js';
import { scoreFlight } from './sim/scoring.js';
import { createWorld } from './scene/world.js';
import { buildAircraftModel } from './scene/model.js';
import { drawInstruments } from './ui/instruments.js';
import { InputController, bindStick, bindThrottle, bindHold } from './input.js';
import { loadRecords, saveRecord, deleteRecord, buildRecord } from './records.js';
import { loadSettings, saveSettings, qualityParams } from './settings.js';

const $ = (id) => document.getElementById(id);
const settings = loadSettings();
const cfg = {
  aircraftId: 'c172', airportId: 'zggg', runwayIdx: 0,
  weatherId: 'clear', timeId: 'day', windDirDeg: 23, fuelFrac: 0.6,
};

let screen = 'menu';
function show(id) {
  for (const s of ['menu', 'panel-custom', 'panel-hangar', 'panel-settings', 'panel-records', 'panel-help', 'flight', 'results'])
    $(s).classList.toggle('hidden', s !== id);
  screen = id;
  if (id === 'panel-hangar') startHangarPreview(); else stopHangarPreview();
  if (id === 'panel-records') renderRecords();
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
    s: `${a.type}<br>最大速度 ${a.cruiseKt} kt 巡航 · 失速 ${a.stallFlapsKt} kt（襟翼）`,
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

  $('windDirVal').textContent = `${cfg.windDirDeg}°`;
  const ac = getAircraft(cfg.aircraftId);
  $('fuelVal').textContent = `${Math.round(cfg.fuelFrac * 100)}%（约 ${Math.round(ac.fuelCapKg * cfg.fuelFrac)} kg）`;
}
$('windDir').addEventListener('input', (e) => { cfg.windDirDeg = +e.target.value; $('windDirVal').textContent = `${cfg.windDirDeg}°`; });
$('fuelFrac').addEventListener('input', (e) => {
  cfg.fuelFrac = +e.target.value / 100;
  const ac = getAircraft(cfg.aircraftId);
  $('fuelVal').textContent = `${e.target.value}%（约 ${Math.round(ac.fuelCapKg * cfg.fuelFrac)} kg）`;
});

// ---------------- 飞机库预览 ----------------
let hangar = null;
function startHangarPreview() {
  const cv = $('hangarCanvas');
  if (!hangar) {
    let renderer = null;
    try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); } catch (e) { renderer = null; }
    if (!renderer) {
      cv.style.display = 'none';
      if (cv.parentElement) cv.parentElement.insertAdjacentHTML('beforeend', '<div class="note">当前浏览器禁用 WebGL，飞机库 3D 预览已隐藏（不影响飞行）</div>');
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
function renderHangarList() {
  cardRow($('hangarList'), AIRCRAFT.map(a => ({ t: a.name, s: a.type })),
    i => AIRCRAFT[i].id === (hangar.acId || cfg.aircraftId),
    i => { hangar.acId = AIRCRAFT[i].id; renderHangarList(); });
  const ac = getAircraft(hangar.acId || cfg.aircraftId);
  if (hangar.group) { hangar.scene.remove(hangar.group); }
  const built = buildAircraftModel(ac);
  hangar.group = built.group;
  hangar.group.position.y = -built.group.userData.gearHeight * 0.4;
  hangar.scene.add(hangar.group);
  const row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
  $('hangarSpecs').innerHTML =
    row('机型', ac.name) + row('类型', ac.type) + row('发动机', ac.engine) +
    row('最大起飞重量', ac.mtowKg.toLocaleString() + ' kg') +
    row('空机重量', ac.emptyKg.toLocaleString() + ' kg') +
    row('燃油容量', ac.fuelCapL.toLocaleString() + ' L') +
    (ac.engineKind === 'jet' ? row('最大推力', '2 × 121.4 kN') : row('功率', ac.powerHp + ' hp')) +
    row('失速速度（襟翼）', ac.stallFlapsKt + ' kt') +
    row('起飞抬轮速度', ac.rotateKt + ' kt') +
    row('巡航速度', ac.cruiseKt + ' kt') +
    row('最大速度', ac.vneKt + ' kt') +
    row('模型精度', ac.modelNote) +
    `<p class="note">数据来源：制造商公开规格与 POH/FCOM 公开数据，详见项目 ASSETS.md。</p>`;
}

// ---------------- 设置 ----------------
function renderSettings() {
  document.querySelectorAll('#selQuality .chip').forEach(ch => {
    ch.classList.toggle('sel', ch.dataset.q === settings.quality);
    ch.onclick = () => { settings.quality = ch.dataset.q; saveSettings(settings); renderSettings(); };
  });
  $('sens').value = Math.round(settings.sensitivity * 100);
  $('sensVal').textContent = settings.sensitivity.toFixed(2) + '×';
  $('chkGauges').checked = settings.showGauges;
}
$('sens').addEventListener('input', (e) => {
  settings.sensitivity = +e.target.value / 100;
  $('sensVal').textContent = settings.sensitivity.toFixed(2) + '×';
  saveSettings(settings);
  input.sensitivity = settings.sensitivity;
});
$('chkGauges').addEventListener('change', (e) => { settings.showGauges = e.target.checked; saveSettings(settings); });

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
$('helpText').innerHTML = `
<h4>飞行流程</h4>
<p>① 在地面点「启动发动机」→ ② 点一下「刹车」按钮松开驻车刹车（再按住是刹车）→ ③ 推油门滑行、对正跑道 → ④ 达到抬轮速度（C172 约 55 kt / 737 约 150 kt）拉杆起飞 → ⑤ 爬升、转弯、巡航 → ⑥ 下降进近：放襟翼、放起落架、对准跑道 → ⑦ 低空拉平、收油门、接地、刹车停稳 → ⑧ 点「结束飞行并结算」。</p>
<h4>触控（安卓）</h4>
<table>
<tr><td>左侧摇杆</td><td>上下=俯仰（向下拉=抬头），左右=横滚；松手回中</td></tr>
<tr><td>◀ 舵 / 舵 ▶</td><td>按住使用方向舵（地面滑行转向、空中协调转弯）</td></tr>
<tr><td>油门滑块</td><td>上下拖动，松手保持</td></tr>
<tr><td>襟翼</td><td>点按逐级放下/收起</td></tr>
<tr><td>起落架</td><td>点按收放（C172 为固定起落架）</td></tr>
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
</table>
<h4>飞行要点</h4>
<p>速度不足或迎角过大会失速：听到失速警告请推杆减小迎角、加油门改出。着陆前务必放下起落架（737），接地下降率超过 3.2 m/s 会造成损伤、超过 6.5 m/s 坠毁。拉平后要收油门，否则地面效应会让飞机浮着不落地。风会影响地速与着陆漂移，侧风时用方向舵修正。</p>
<h4>评分规则（公开）</h4>
<p>满分 100：接地下降率 ≤1.0 m/s 不扣，越大扣越多（&gt;3.2 扣 40）；中心线偏差 ≤5 m 不扣，偏出跑道扣 25；接地速度偏离参考值 &gt;10 kt 起扣；每次失速扣 5；超速扣 10；未放起落架着陆扣 30；坠毁 0 分。完整规则见项目 README。</p>
<h4>物理模型说明</h4>
<p>本作使用自研 JavaScript 飞行动力学：升力/阻力由气动极曲线实时计算（含失速、地面效应、襟翼与起落架增阻），推力随发动机转速与空气密度变化，燃油随油门消耗，风真实进入地速计算。JSBSim 无官方浏览器版本，故未采用（详见项目 REVIEW.md）。飞机与机场数据为公开真实数据；3D 模型与机场建筑为程序化简化模型。</p>`;

// ---------------- 导航 ----------------
$('btnQuick').onclick = () => startFlight();
$('btnCustom').onclick = () => { renderCustom(); show('panel-custom'); };
$('btnAirports').onclick = () => { renderCustom(); show('panel-custom'); };
$('btnHangar').onclick = () => { if (hangar) hangar.acId = cfg.aircraftId; show('panel-hangar'); };
$('btnRecords').onclick = () => show('panel-records');
$('btnSettings').onclick = () => { renderSettings(); show('panel-settings'); };
$('btnHelp').onclick = () => show('panel-help');
$('btnStartCustom').onclick = () => startFlight();
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => show('menu'));

// ---------------- 飞行会话 ----------------
let flight = null;
let renderer = null;
// 依次尝试多组 WebGL 参数（软件渲染/旧 WebView 常常只接受其中某一组），全失败才降级 2D
function createWebGL() {
  const opts = [
    { antialias: true, powerPreference: 'high-performance' },
    { antialias: false, powerPreference: 'default' },
    { antialias: false, powerPreference: 'low-power', alpha: false, depth: true, stencil: false },
    { antialias: false, alpha: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false },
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
  const gsMs = N(d.gsKt) * 0.5144;
  if (flight) flight.gndScroll = (flight.gndScroll || 0) + gsMs * N(dt, 0.016);
  const pitch = N(d.pitch), roll = N(d.roll), altFt = N(d.altFt);
  const K = H / 62;                                  // 每度俯仰 ≈ 高度的 1.6%
  const cy = H * 0.42;

  // 天空
  const hz = Math.min(0.9, Math.max(0.08, 0.55 - altFt / 22000));
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#3f7fc4');
  sky.addColorStop(hz, '#a8d4f2');
  sky.addColorStop(1, '#d9eefb');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2, cy);
  ctx.rotate(-roll * Math.PI / 180);
  ctx.translate(0, pitch * K);

  // 地面 + 远处雾带
  ctx.fillStyle = '#5b7a49';
  ctx.fillRect(-W * 1.5, 0, W * 3.0, H * 1.8);
  ctx.fillStyle = 'rgba(160,196,170,.5)';
  ctx.fillRect(-W * 1.5, -8, W * 3.0, 8);

  // 跑道透视投影（相机高 ≈ 离地高度）
  const f = (H / 2) / Math.tan(31 * Math.PI / 180);
  const camH = Math.max(7.5, N(st.pos.y) + 7.5);   // 抬高视角，2D 里跑道和标线才读得出来
  const P = (lat, dist) => [f * lat / dist, f * camH / dist];
  const wHalf = Math.max(22, N(st.rwy && st.rwy.widthM, 60) / 2);
  const dNear = 1.2, dFar = 6000;
  const q = [P(-wHalf, dNear), P(wHalf, dNear), P(wHalf, dFar), P(-wHalf, dFar)];
  ctx.beginPath();
  ctx.moveTo(q[0][0], q[0][1]); ctx.lineTo(q[1][0], q[1][1]);
  ctx.lineTo(q[2][0], q[2][1]); ctx.lineTo(q[3][0], q[3][1]);
  ctx.closePath();
  ctx.fillStyle = '#3d4952';
  ctx.fill();

  // 跑道边线
  ctx.strokeStyle = 'rgba(242,246,250,.92)';
  ctx.lineWidth = 3;
  for (const sgn of [-1, 1]) {
    const a1 = P(sgn * wHalf, dNear), a2 = P(sgn * wHalf, dFar);
    ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
  }

  // 中线虚线：按地速滚动，透视缩放
  const dashLen = 45, cycle = 82;
  const phase = (flight ? flight.gndScroll : 0) % cycle;
  ctx.fillStyle = 'rgba(246,249,251,.95)';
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
  // 横向接缝线（每 200 m 一道），最近的一道飞快掠过，是最直接的动感来源
  ctx.strokeStyle = 'rgba(255,255,255,.18)';
  for (let a = 200; a <= 1600; a += 200) {
    const l = P(-wHalf + 1.2, a), r = P(wHalf - 1.2, a);
    if (l[1] < -40) continue;
    ctx.lineWidth = Math.max(1, f * 0.35 / a);
    ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(r[0], r[1]); ctx.stroke();
  }

  // 两侧距离标记（每 300 m 一段），提供速度参考
  ctx.fillStyle = 'rgba(236,240,244,.85)';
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
  ctx.restore();

  // 姿态零线参考
  ctx.strokeStyle = 'rgba(255,255,255,.32)';
  ctx.lineWidth = 1.5;
  const lineY = cy + pitch * K;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 96, lineY); ctx.lineTo(W / 2 - 26, lineY);
  ctx.moveTo(W / 2 + 26, lineY); ctx.lineTo(W / 2 + 96, lineY);
  ctx.stroke();

  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,.68)';
  ctx.textAlign = 'center';
  ctx.fillText('2D 视图 · 本浏览器禁用 WebGL', W / 2, H > W ? H * 0.5 : 22);
}

// 全局共享输入控制器（UI 只绑定一次，跨飞行复用）
const input = new InputController({
  sensitivity: settings.sensitivity,
  onAction: (a) => flightAction(a),
});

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
    const world = createWorld(THREE, { airport: ap, runway: rwy, weather: wx, timeId: cfg.timeId, quality: qp });

    setLoad(55, '正在装配飞机…');
    await frame();
    const built = buildAircraftModel(ac);
    world.scene.add(built.group);

    setLoad(75, '正在初始化飞行动力学…');
    await frame();
    const st = createFlight({
      aircraft: ac, airport: ap, runway: rwy,
      fuelKg: Math.round(ac.fuelCapKg * cfg.fuelFrac),
      weatherPreset: wx, windDirDeg: cfg.windDirDeg,
    });
    st._startWall = new Date().toISOString();

    // 复位共享输入
    input.ctl.throttle = 0; input.ctl.elevator = 0; input.ctl.aileron = 0; input.ctl.rudder = 0; input.ctl.brake = false;
    input.stick.x = 0; input.stick.y = 0; input.stick.active = false;
    input.rudderTouch = 0; input.brakeTouch = false;
    input.sensitivity = settings.sensitivity;
    input.attach();

    flight = {
      st, world, built, input, camMode: 0, paused: false, over: false,
      orbit: { yaw: 0.6, pitch: 0.25, dist: ac.lengthM * 2.2 },
      chasePos: null, lastHud: 0, saved: false, crashTimer: 0,
      toastFlags: {},
    };
    bindFlightUI();
    applyCamVisibility();
    if (input._setThrUI) input._setThrUI(0);
    updateSysBtns();
    resize();
    show('flight');
    setLoad(100, '准备就绪');
    setTimeout(() => $('loading').classList.add('hidden'), 250);
    toast('点「启动发动机」开始 · 点一下「刹车」松开驻车刹车', 4200);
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
  flight.world.dispose();
  flight = null;
}

function flightAction(a) {
  if (!flight || flight.over) return;
  const st = flight.st, ac = st.ac;
  if (a === 'gear') {
    if (ac.gearFixed) { toast('C172 为固定起落架，无需收放'); return; }
    st.gearTarget = st.gearTarget > 0.5 ? 0 : 1;
    toast(st.gearTarget ? '起落架放下中…' : '起落架收起中…');
  } else if (a === 'flap') {
    cycleFlap();
  } else if (a === 'camera') {
    flight.camMode = (flight.camMode + 1) % 3;
    applyCamVisibility();
    toast(['驾驶舱视角', '外部追踪视角', '自由观察视角'][flight.camMode]);
  } else if (a === 'pause') {
    togglePause(true);
  } else if (a === 'engine') {
    toggleEngine();
  }
}
function applyCamVisibility() {
  if (!flight) return;
  const hide = flight.camMode === 0;
  (flight.built.parts.cockpitHide || []).forEach(o => { o.visible = !hide; });
}
// ---- 固定 960×540 设计空间：竖屏时自动旋转 90°，不依赖全屏/系统横屏锁 ----
const STAGE_W = 960, STAGE_H = 540;
let stageScale = 1;
function cycleFlap() {
  const st = flight.st, steps = st.ac.flapSteps;
  const cur = steps.indexOf(st.flapTarget);
  const next = (cur + 1) % steps.length;
  st.flapTarget = steps[next];
  toast(`襟翼 ${steps[next]}°`);
}
function toggleEngine() {
  const st = flight.st;
  if (st.eng.on) { stopEngine(st.eng); toast('发动机已关车'); }
  else {
    if (startEngine(st.eng)) toast('发动机启动中…');
    else toast('无燃油，无法启动！');
  }
  updateSysBtns();
}
function togglePause(on) {
  if (!flight) return;
  flight.paused = on;
  $('pauseMenu').classList.toggle('hidden', !on);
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
  $('btnCam').onclick = () => flightAction('camera');
  $('btnPause').onclick = () => togglePause(true);
  // 刹车按钮：点一下切换驻车刹车（不做按住时长/速度门槛，任何时候都能点动）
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
  $('flapState').textContent = Math.round(st.flapTarget) + '°';
  $('gearState').textContent = st.ac.gearFixed ? '固定' : (st.gearPos > 0.9 ? 'DOWN' : st.gearPos < 0.1 ? 'UP' : '···');
  $('btnBrake').classList.toggle('on', st.parkBrake);
  $('btnBrake').innerHTML = st.parkBrake ? '刹车<br>(驻车)' : '刹车';
}

let toastTimer = 0;
function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

const camV = new THREE.Vector3(), tmpM = new THREE.Matrix4();
const UP_AXIS = new THREE.Vector3(0, 1, 0);
function loop(ts) {
  if (!flight) return;
  flight.raf = requestAnimationFrame(loop);
  const now = performance.now();
  const dtReal = Math.min(0.05, flight.lastTs ? (now - flight.lastTs) / 1000 : 0.016);
  flight.lastTs = now;
  const st = flight.st;
  if (!flight.paused && !flight.over) {
    const ctl = flight.input.update(dtReal);
    // 物理以固定 1/60 步长推进（内部再细分子步）
    flight.acc = (flight.acc || 0) + dtReal;
    let n = 0;
    while (flight.acc >= 1 / 60 && n < 4) { stepFlight(st, ctl, 1 / 60); flight.acc -= 1 / 60; n++; }
    if (n === 4) flight.acc = 0;
  }
  const d = st.derived;
  const { f, r, u } = getBasis(st);
  const grp = flight.built.group;
  const gearH = grp.userData.gearHeight;
  const renderY = st.pos.y + gearH * (0.22 + 0.78 * st.gearPos);
  // FDM 状态是跑道局部系；渲染位置须按跑道航向旋到世界系（与机场组同变换），
  // 否则航向非正北时飞机模型会偏离跑道（偏离量随离原点距离增大）。
  grp.position.set(st.pos.x, renderY, st.pos.z)
    .applyAxisAngle(UP_AXIS, -st.rwy.headingDeg * Math.PI / 180);
  const negF = { x: -f.x, y: -f.y, z: -f.z };
  tmpM.makeBasis(new THREE.Vector3(r.x, r.y, r.z), new THREE.Vector3(u.x, u.y, u.z), new THREE.Vector3(negF.x, negF.y, negF.z));
  grp.quaternion.setFromRotationMatrix(tmpM);
  // 螺旋桨与起落架动画
  const parts = flight.built.parts;
  if (parts.prop) parts.prop.rotation.z -= dtReal * (2 + (d.rpm || 0) * 0.03);
  if (parts.gear && !st.ac.gearFixed) {
    parts.gear.position.y = -(1 - st.gearPos) * 2.4;
    parts.gear.visible = st.gearPos > 0.03;
  }
  // 相机
  const cam = flight.cam || (flight.cam = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 42000));
  const acPos = grp.position;
  if (flight.camMode === 0) {
    const eye = grp.userData.eye;
    const ex = acPos.x + r.x * eye.x + u.x * eye.y - f.x * eye.z;
    const ey = acPos.y + r.y * eye.x + u.y * eye.y - f.y * eye.z;
    const ez = acPos.z + r.z * eye.x + u.z * eye.y - f.z * eye.z;
    cam.position.set(ex, ey, ez);
    cam.up.set(u.x, u.y, u.z);
    cam.lookAt(ex + f.x * 60, ey + f.y * 60, ez + f.z * 60);
  } else if (flight.camMode === 1) {
    const dist = st.ac.lengthM * 1.15 + 6;
    const tx = acPos.x - f.x * dist + u.x * dist * 0.32;
    const ty = Math.max(acPos.y - f.y * dist + u.y * dist * 0.32, 1.2);
    const tz = acPos.z - f.z * dist + u.z * dist * 0.32;
    if (!flight.chasePos) flight.chasePos = new THREE.Vector3(tx, ty, tz);
    flight.chasePos.lerp(camV.set(tx, ty, tz), 1 - Math.exp(-dtReal * 5));
    cam.position.copy(flight.chasePos);
    cam.up.set(0, 1, 0);
    cam.lookAt(acPos.x + f.x * 20, acPos.y + f.y * 20, acPos.z + f.z * 20);
  } else {
    const o = flight.orbit;
    const cx = acPos.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist;
    const cyy = acPos.y + Math.sin(o.pitch) * o.dist;
    const cz = acPos.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist;
    cam.position.set(cx, Math.max(cyy, 0.8), cz);
    cam.up.set(0, 1, 0);
    cam.lookAt(acPos.x, acPos.y, acPos.z);
  }
  flight.world.update(dtReal, acPos);
  if (renderer) renderer.render(flight.world.scene, cam);
  else if (ctx2d) draw2D(st, d, dtReal);

  // HUD（约 8Hz）
  if (now - flight.lastHud > 120) {
    flight.lastHud = now;
    const hdg = String(Math.round(d.heading)).padStart(3, '0');
    $('hudLeft').innerHTML =
      `空速 <b>${Math.round(d.iasKt)}</b> kt<br>高度 <b>${Math.round(d.altFt)}</b> ft<br>航向 <b>${hdg}°</b> · 升降 <b>${d.vsFpm >= 0 ? '+' : ''}${Math.round(d.vsFpm)}</b> fpm`;
    $('hudRight').innerHTML =
      `${st.ac.short} · ${st.ap.icao} ${st.rwy.id}<br>燃油 <b>${Math.round(d.fuelKg)}</b> kg · ${st.wx.name}<br>${st.onGround ? '地面' : '空中'} · ${d.engineRunning ? '发动机运转' : '发动机停车'}`;
    if (settings.showGauges) drawInstruments($('gauges'), d, st.ac, flight.input.ctl, gearWarnCheck(st));
    $('gauges').style.display = settings.showGauges ? '' : 'none';
    updateSysBtns();
    // 警告
    const warn = $('warnBanner');
    if (d.stalled) { warn.textContent = '⚠ 失速 STALL'; warn.classList.remove('hidden'); }
    else if (gearWarnCheck(st)) { warn.textContent = '⚠ 起落架未放下'; warn.classList.remove('hidden'); }
    else warn.classList.add('hidden');
    if (d.fuelLow && !flight.toastFlags.fuel) { flight.toastFlags.fuel = true; toast('⚠ 燃油不足（低于 15%）'); }
    if (st.eng.flameout && !flight.toastFlags.flame) { flight.toastFlags.flame = true; toast('⚠ 燃油耗尽，发动机停车！'); }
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
function gearWarnCheck(st) {
  return !st.ac.gearFixed && !st.onGround && st.gearPos < 0.9 && st.pos.y < 260 && st.derived.vsMs < 0.5;
}

function endFlight(stopped) {
  if (!flight || flight.saved) { if (flight) { cleanupFlight(); show('results'); } return; }
  const st = flight.st;
  const result = scoreFlight(st, stopped);
  const rec = buildRecord(st, result);
  saveRecord(rec);
  flight.saved = true;
  $('resultTitle').textContent = st.crashed ? '💥 坠毁' : result.success ? '🛬 着陆成功' : '飞行结束（未完成）';
  $('resultScore').textContent = result.score;
  $('resultGrade').textContent = result.grade;
  const s = st.stats, td = s.touchdown;
  const row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
  $('resultStats').innerHTML =
    row('飞机 / 机场', `${st.ac.name} · ${st.ap.name} ${st.rwy.id} 跑道`) +
    row('飞行时长', `${Math.floor(s.totalTime / 60)}分${Math.round(s.totalTime % 60)}秒`) +
    row('飞行距离', `${(s.distanceM / 1000).toFixed(1)} km`) +
    row('最大高度', `${Math.round(s.maxAltMsl)} m`) +
    row('最大速度', `${Math.round(s.maxSpeedKt)} kt`) +
    row('剩余燃油', `${Math.round(st.eng.fuelKg)} kg`) +
    (td ? row('接地速度', `${td.speedKt.toFixed(0)} kt`) + row('接地下降率', `${td.sinkMs.toFixed(1)} m/s`) + row('中心线偏差', `${td.latDevM.toFixed(0)} m`) : row('着陆', '未接地'));
  $('resultItems').innerHTML = result.items.map(i =>
    `<div>${i.delta < 0 ? '−' : ''}${i.delta !== 0 ? Math.abs(i.delta) + ' 分 · ' : ''}${i.label}${i.note ? '（' + i.note + '）' : ''}</div>`).join('');
  $('resultEvents').innerHTML = s.events.length
    ? s.events.map(e => `<div>${Math.floor(e.t / 60)}:${String(Math.floor(e.t % 60)).padStart(2, '0')} · ${e.text}</div>`).join('')
    : '<div>无特殊事件</div>';
  cleanupFlight();
  show('results');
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
    if (renderer) renderer.setSize(vw, vh, false);
  else if (ctx2d) { const cv = $('gl'); cv.width = Math.round(vw); cv.height = Math.round(vh); }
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
