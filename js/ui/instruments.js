// HENG FLIGHT SIMULATOR — 飞行仪表（Canvas 绘制，数据全部来自模拟状态）
// 布局：左侧 5 个圆形表（空速/姿态/高度/航向/垂直速度），右侧独立发动机/燃油面板，
// 两块区域在 920×170 画布内严格分区、任何分辨率下都不重叠（见 LAYOUT 常量）。
// 所有数值经 fmt() 过滤，NaN/undefined 一律显示 0，不会把 NaN 露到屏幕上。

const LAYOUT = {
  R: 56,                              // 表盘半径
  cx: [64, 196, 328, 460, 592],       // 5 个表心 x（右侧 620 之后留给发动机面板）
  panelX: 664, panelW: 212,           // 发动机/燃油面板
};

function fmt(v, dflt = 0) { return Number.isFinite(v) ? v : dflt; }
function fmtInt(v, dflt = 0) { return Math.round(fmt(v, dflt)); }

// 圆角矩形路径：旧 WebView（pre-2022 Safari / 旧安卓）没有 roundRect，
// 直接调用会每帧抛错令整个仪表盘空白；缺失时退回直角 rect（r23 N12）
function rr(g, x, y, w, h, r) {
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

export function drawInstruments(cv, d, ac, ctl, gearWarn, units = 'imperial') {
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(9,13,19,0.94)';
  rr(g, 0, 0, W, H, 14); g.fill();

  const metric = units === 'metric';
  const cy = H / 2, R = LAYOUT.R, xs = LAYOUT.cx;
  const spdKt = fmt(d.iasKt);
  const spdVal = metric ? spdKt * 1.852 : spdKt;
  const spdMax = metric ? (ac.id === 'c172' ? 370 : 780) : (ac.id === 'c172' ? 200 : 420);
  const spdRed = metric ? ac.vneKt * 1.852 : ac.vneKt;
  const altFt = fmt(d.altFt);
  const altVal = metric ? altFt * 0.3048 : altFt;
  const vsFpm = fmt(d.vsFpm);

  // ---- 空速表（带 V 速色弧：白弧=襟翼可用、绿弧=正常、红线=VNE/VMO、▸=VR） ----
  gaugeBase(g, xs[0], cy, R, metric ? 'IAS km/h' : 'IAS kt');
  const toShown = (kt) => (metric ? kt * 1.852 : kt);
  speedGauge(g, xs[0], cy, R, {
    val: spdVal, max: spdMax,
    stallFlaps: toShown(fmt(d.stallKt)),
    stallClean: toShown(fmt(ac.stallCleanKt)),
    vfe: toShown(fmt(d.vfeKt)),
    vne: spdRed,
    vr: toShown(fmt(d.vrKt)),
  });
  num(g, xs[0], cy + R * 0.54, Math.round(spdVal), 19);

  // ---- 姿态仪 ----
  attitude(g, xs[1], cy, R, fmt(d.pitch), fmt(d.roll));
  label(g, xs[1], cy + R + 13, 'ATT');

  // ---- 高度表 ----
  gaugeBase(g, xs[2], cy, R, metric ? 'ALT m' : 'ALT ft');
  needle(g, xs[2], cy, R * 0.82, (altVal % 1000) / 1000 * 360 - 90);
  num(g, xs[2], cy + R * 0.54, Math.round(altVal), 16);

  // ---- 航向 ----
  compass(g, xs[3], cy, R, fmt(d.heading));
  label(g, xs[3], cy + R + 13, 'HDG ' + String(Math.round(fmt(d.heading))).padStart(3, '0'));

  // ---- 垂直速度 ----
  gaugeBase(g, xs[4], cy, R, metric ? 'VS m/min' : 'VS fpm');
  const vsShown = metric ? vsFpm * 0.3048 : vsFpm;          // m/min
  const vsC = Math.max(-2000, Math.min(2000, vsFpm));
  needle(g, xs[4], cy, R * 0.82, -90 + (vsC / 2000) * 130);
  num(g, xs[4], cy + R * 0.54, (vsShown >= 0 ? '+' : '') + Math.round(vsShown / 10) * 10, 14);

  // ---- 右侧发动机/燃油/构型面板（完全在 xs[4] 表盘之外） ----
  const rx = LAYOUT.panelX, bw = LAYOUT.panelW;
  // 独立底板 + 左侧分隔线：与 5 个圆表在视觉上分开，任何分辨率下都清楚是两块区域
  g.fillStyle = 'rgba(6,10,15,0.55)';
  rr(g, rx - 18, 8, bw + 30, H - 16, 10); g.fill();
  g.strokeStyle = 'rgba(90,130,170,0.45)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(rx - 18, 8); g.lineTo(rx - 18, H - 8); g.stroke();
  const rows = [
    { y: 20, label: ac.engineKind === 'jet' ? 'N1 %' : 'RPM',
      frac: ac.engineKind === 'jet' ? fmt(d.n1) / 104 : fmt(d.rpm) / ac.maxRpm,
      color: (ac.engineKind === 'jet' ? fmt(d.n1) > 100 : fmt(d.rpm) > ac.maxRpm * 0.96) ? '#e74c3c' : '#57c46a',
      val: ac.engineKind === 'jet' ? fmtInt(d.n1) + '%' : String(Math.round(fmt(d.rpm) / 10) * 10) },
    { y: 46, label: 'THR %', frac: fmt(ctl.throttle), color: '#e8b23a', val: fmtInt(ctl.throttle * 100) + '%' },
    { y: 72, label: ac.engineKind === 'jet' ? 'EGT ℃' : '油流 kg/h',
      frac: ac.engineKind === 'jet' ? fmt(d.egtC) / 900 : fmt(d.ffKgH) / (ac.fuelBurnKgPerHFull || 36),
      color: ac.engineKind === 'jet'
        ? (fmt(d.egtC) > 860 ? '#e74c3c' : '#7fd3ff')
        : (fmt(d.ffKgH) > (ac.fuelBurnKgPerHFull || 36) * 1.02 ? '#e74c3c' : '#7fd3ff'),
      val: ac.engineKind === 'jet' ? fmtInt(d.egtC) : fmtInt(d.ffKgH) },
    { y: 98, label: 'FUEL kg', frac: fmt(d.fuelFrac), color: fmt(d.fuelFrac) < 0.15 ? '#e74c3c' : '#4aa3d8',
      val: fmtInt(d.fuelKg) },
  ];
  // 每行：标签在左、数值右对齐放在同一基线，进度条在下方独立一行
  // （旧版把数值画在 15px 高的条内，缩小到手机尺寸后字比条还高，会被上下行裁切）
  for (const r of rows) {
    g.fillStyle = '#d7e6f3'; g.font = 'bold 11px system-ui'; g.textAlign = 'left';
    g.fillText(r.label, rx, r.y);
    g.textAlign = 'right';
    g.fillStyle = '#ffffff'; g.font = 'bold 11.5px system-ui';
    g.fillText(r.val, rx + bw, r.y);
    g.textAlign = 'left';
    bar(g, rx, r.y + 4, bw, 10, r.frac, r.color);
  }
  // 构型指示（一行两列，留足间距）
  const gearTxt = ac.gearFixed ? 'GEAR 固定'
    : 'GEAR ' + (fmt(d.gearPos) > 0.9 ? 'DOWN' : fmt(d.gearPos) < 0.1 ? 'UP' : '···');
  g.font = 'bold 12px system-ui'; g.textAlign = 'left';
  g.fillStyle = fmt(d.gearPos) > 0.9 ? '#57c46a' : fmt(d.gearPos) < 0.1 ? '#e74c3c' : '#e8b23a';
  g.fillText(gearTxt, rx, 132);
  g.fillStyle = '#dfe9f2';
  g.textAlign = 'right';
  g.fillText('FLAP ' + flapText(ac, fmt(d.flapDeg)), rx + bw, 132);
  g.textAlign = 'left';
  if (gearWarn) {
    g.fillStyle = '#e74c3c'; g.font = 'bold 12px system-ui';
    g.fillText('⚠ GEAR', rx, 151);
  }
  if (d.stalled) {
    g.fillStyle = '#ff3b30'; g.font = 'bold 17px system-ui'; g.textAlign = 'center';
    g.fillText('STALL', xs[1], cy - R - 6);
  }
  g.textAlign = 'left';
}

// 襟翼文案：空客按 CONF 档位，波音/塞斯纳按角度
function flapText(ac, v) {
  if (ac && ac.flapMode === 'conf') {
    const steps = ac.flapSteps || [];
    const i = steps.indexOf(v);
    return i <= 0 ? '0' : (i === steps.length - 1 ? 'FULL' : 'CONF ' + i);
  }
  return Math.round(v) + '°';
}

function gaugeBase(g, x, y, R, title) {
  g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2);
  g.fillStyle = '#12181f'; g.fill();
  g.lineWidth = 2; g.strokeStyle = '#3d4a58'; g.stroke();
  g.fillStyle = '#8fa5ba'; g.font = '10px system-ui'; g.textAlign = 'center';
  g.fillText(title, x, y - R * 0.52);
}
function needle(g, x, y, len, deg) {
  const a = deg * Math.PI / 180;
  g.beginPath(); g.moveTo(x, y);
  g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
  g.lineWidth = 3; g.strokeStyle = '#ffd34d'; g.stroke();
  g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fillStyle = '#ffd34d'; g.fill();
}
// 空速表：白弧（襟翼可用速度带）→ 绿弧（正常）→ 红线（VNE），另有 VR 标记 ▸
function speedGauge(g, x, y, R, o) {
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  const ang = (v) => a0 + Math.max(0, Math.min(1, v / (o.max || 1))) * (a1 - a0);
  const ring = (from, to, color, r) => {
    if (!(to > from)) return;
    g.beginPath(); g.arc(x, y, r, ang(from), ang(to));
    g.lineWidth = 3; g.strokeStyle = color; g.stroke();
  };
  ring(0, o.max, '#2b3642', R * 0.86);                      // 底盘刻度
  if (o.vfe > o.stallFlaps) ring(o.stallFlaps, o.vfe, '#e8eef5', R * 0.80);   // 白弧：襟翼可用
  if (o.vne > o.stallClean) ring(o.stallClean, o.vne, '#57c46a', R * 0.92);   // 绿弧：正常
  if (o.vne > 0) {                                          // 红线：VNE/VMO
    const ra = ang(o.vne);
    g.beginPath();
    g.moveTo(x + Math.cos(ra) * R * 0.80, y + Math.sin(ra) * R * 0.80);
    g.lineTo(x + Math.cos(ra) * R * 0.99, y + Math.sin(ra) * R * 0.99);
    g.lineWidth = 4; g.strokeStyle = '#e74c3c'; g.stroke();
  }
  if (o.vr > 0 && o.vr < o.max) {                           // VR 标记（抬轮速度）
    const ra = ang(o.vr), rr = R * 0.70;
    g.beginPath();
    g.moveTo(x + Math.cos(ra) * rr, y + Math.sin(ra) * rr);
    g.lineTo(x + Math.cos(ra) * (rr + 7) - 3, y + Math.sin(ra) * (rr + 7) + 3);
    g.lineTo(x + Math.cos(ra) * (rr + 7) + 3, y + Math.sin(ra) * (rr + 7) + 3);
    g.closePath(); g.fillStyle = '#8fa5ba'; g.fill();
  }
  g.beginPath(); g.moveTo(x, y);
  g.lineTo(x + Math.cos(ang(o.val)) * R * 0.74, y + Math.sin(ang(o.val)) * R * 0.74);
  g.lineWidth = 3; g.strokeStyle = '#ffd34d'; g.stroke();
  g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fillStyle = '#ffd34d'; g.fill();
}

function attitude(g, x, y, R, pitch, roll) {
  g.save();
  g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.clip();
  g.translate(x, y);
  g.rotate(-roll * Math.PI / 180);
  const py = Math.max(-R, Math.min(R, pitch * (R / 28)));
  g.fillStyle = '#2f6fb4'; g.fillRect(-R, -R + py, R * 2, R * 2);
  g.fillStyle = '#7a5230'; g.fillRect(-R, py, R * 2, R * 2);
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.5;
  for (const p of [-20, -10, 10, 20]) {
    const yy = py + p * (R / 28), wdt = p % 20 === 0 ? R * 0.42 : R * 0.26;
    g.beginPath(); g.moveTo(-wdt / 2, yy); g.lineTo(wdt / 2, yy); g.stroke();
  }
  g.restore();
  g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2);
  g.lineWidth = 2; g.strokeStyle = '#3d4a58'; g.stroke();
  g.strokeStyle = '#ffd34d'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(x - R * 0.55, y); g.lineTo(x - R * 0.16, y); g.lineTo(x - R * 0.16, y + 5);
  g.moveTo(x + R * 0.55, y); g.lineTo(x + R * 0.16, y); g.lineTo(x + R * 0.16, y + 5); g.stroke();
  g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fillStyle = '#ffd34d'; g.fill();
}
function compass(g, x, y, R, hdg) {
  gaugeBase(g, x, y, R, '');
  g.save();
  g.beginPath(); g.arc(x, y, R * 0.92, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#dfe9f2'; g.font = 'bold 11px system-ui'; g.textAlign = 'center';
  const pts = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];
  for (const [deg, t] of pts) {
    const rel = (deg - hdg) * Math.PI / 180;
    g.fillText(t, x + Math.sin(rel) * R * 0.68, y - Math.cos(rel) * R * 0.68 + 4);
  }
  g.restore();
  g.beginPath(); g.moveTo(x, y - R - 1); g.lineTo(x - 5, y - R - 9); g.lineTo(x + 5, y - R - 9);
  g.closePath(); g.fillStyle = '#ffd34d'; g.fill();
}
function bar(g, x, y, w, h, frac, color) {
  g.fillStyle = '#232c36'; g.fillRect(x, y, w, h);
  const f = Math.max(0, Math.min(1, fmt(frac, 0)));
  g.fillStyle = color; g.fillRect(x, y, w * f, h);
  g.strokeStyle = '#3d4a58'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
}
function num(g, x, y, v, size) {
  g.fillStyle = '#ffffff'; g.font = `bold ${size}px system-ui`; g.textAlign = 'center';
  g.fillText(String(Number.isFinite(v) ? v : 0), x, y);
}
function label(g, x, y, t) {
  g.fillStyle = '#8fa5ba'; g.font = '11px system-ui'; g.textAlign = 'center';
  g.fillText(t, x, y);
}
