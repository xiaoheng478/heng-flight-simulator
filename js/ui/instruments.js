// HENG FLIGHT SIMULATOR — 飞行仪表（Canvas 绘制，数据全部来自模拟状态）
// 六联仪表：空速 / 姿态 / 高度 / 航向 / 垂直速度 + 发动机 + 燃油 + 襟翼/起落架指示
export function drawInstruments(cv, d, ac, ctl, gearWarn) {
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,14,20,0.82)';
  g.beginPath(); g.roundRect(0, 0, W, H, 14); g.fill();

  const cy = H / 2, R = H * 0.40;
  const xs = [R + 14, R * 3 + 30, R * 5 + 46, R * 7 + 62, R * 9 + 78];
  // ---- 空速表 ----
  gaugeBase(g, xs[0], cy, R, 'IAS kt');
  arcScale(g, xs[0], cy, R, d.iasKt, 0, ac.id === 'c172' ? 200 : 420, ac.vneKt);
  num(g, xs[0], cy + R * 0.52, Math.round(d.iasKt), 20);
  // ---- 姿态仪 ----
  attitude(g, xs[1], cy, R, d.pitch, d.roll);
  label(g, xs[1], cy + R + 12, 'ATT');
  // ---- 高度表 ----
  gaugeBase(g, xs[2], cy, R, 'ALT ft');
  needle(g, xs[2], cy, R * 0.82, (d.altFt % 1000) / 1000 * 360 - 90);
  num(g, xs[2], cy + R * 0.52, Math.round(d.altFt), 17);
  // ---- 航向 ----
  compass(g, xs[3], cy, R, d.heading);
  label(g, xs[3], cy + R + 12, 'HDG ' + String(Math.round(d.heading)).padStart(3, '0'));
  // ---- 垂直速度 ----
  gaugeBase(g, xs[4], cy, R, 'VS fpm');
  const vsC = Math.max(-2000, Math.min(2000, d.vsFpm));
  needle(g, xs[4], cy, R * 0.82, -90 + (vsC / 2000) * 130);
  num(g, xs[4], cy + R * 0.52, (d.vsFpm >= 0 ? '+' : '') + Math.round(d.vsFpm / 10) * 10, 15);

  // ---- 右侧：发动机/燃油/构型（数值画在条内，保证不溢出） ----
  const rx = W - 196;
  const bw = 104;
  g.textAlign = 'left';
  if (ac.engineKind === 'jet') {
    g.fillStyle = '#9fb4c8'; g.font = '11px system-ui';
    g.fillText('N1 %', rx, cy - R * 0.72);
    bar(g, rx, cy - R * 0.62, bw, 14, d.n1 / 104, d.n1 > 100 ? '#e74c3c' : '#57c46a');
    barVal(g, rx, cy - R * 0.62, bw, 14, d.n1.toFixed(0));
  } else {
    g.fillStyle = '#9fb4c8'; g.font = '11px system-ui';
    g.fillText('RPM', rx, cy - R * 0.72);
    bar(g, rx, cy - R * 0.62, bw, 14, d.rpm / ac.maxRpm, d.rpm > ac.maxRpm * 0.96 ? '#e74c3c' : '#57c46a');
    barVal(g, rx, cy - R * 0.62, bw, 14, String(Math.round(d.rpm / 10) * 10));
  }
  g.fillStyle = '#9fb4c8'; g.font = '11px system-ui';
  g.fillText('THR %', rx, cy - R * 0.18);
  bar(g, rx, cy - R * 0.08, bw, 14, ctl.throttle, '#e8b23a');
  barVal(g, rx, cy - R * 0.08, bw, 14, String(Math.round(ctl.throttle * 100)));
  g.fillStyle = '#9fb4c8'; g.font = '11px system-ui';
  g.fillText('FUEL', rx, cy + R * 0.38);
  bar(g, rx, cy + R * 0.48, bw, 14, d.fuelFrac, d.fuelLow ? '#e74c3c' : '#4aa3d8');
  barVal(g, rx, cy + R * 0.48, bw, 14, Math.round(d.fuelKg) + 'kg');
  // 构型指示
  g.font = 'bold 13px system-ui';
  g.fillStyle = d.gearPos > 0.9 ? '#57c46a' : d.gearPos < 0.1 ? '#e74c3c' : '#e8b23a';
  g.fillText(ac.gearFixed ? 'GEAR 固定' : 'GEAR ' + (d.gearPos > 0.9 ? 'DOWN' : d.gearPos < 0.1 ? 'UP' : '···'), rx, cy + R * 0.86);
  g.fillStyle = '#dfe9f2';
  g.fillText('FLAP ' + Math.round(d.flapDeg) + '°', rx + 92, cy + R * 0.86);
  if (gearWarn) {
    g.fillStyle = '#e74c3c'; g.font = 'bold 14px system-ui';
    g.fillText('⚠ GEAR', rx, cy + R * 1.08);
  }
  if (d.stalled) {
    g.fillStyle = '#ff3b30'; g.font = 'bold 17px system-ui'; g.textAlign = 'center';
    g.fillText('STALL', xs[1], cy - R - 4);
  }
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
function arcScale(g, x, y, R, val, min, max, redline) {
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  g.beginPath(); g.arc(x, y, R * 0.86, a0, a1);
  g.lineWidth = 3; g.strokeStyle = '#57c46a'; g.stroke();
  if (redline) {
    const ra = a0 + (redline - min) / (max - min) * (a1 - a0);
    g.beginPath(); g.moveTo(x + Math.cos(ra) * R * 0.78, y + Math.sin(ra) * R * 0.78);
    g.lineTo(x + Math.cos(ra) * R * 0.95, y + Math.sin(ra) * R * 0.95);
    g.lineWidth = 4; g.strokeStyle = '#e74c3c'; g.stroke();
  }
  const va = a0 + Math.max(0, Math.min(1, (val - min) / (max - min))) * (a1 - a0);
  g.beginPath(); g.moveTo(x, y);
  g.lineTo(x + Math.cos(va) * R * 0.8, y + Math.sin(va) * R * 0.8);
  g.lineWidth = 3; g.strokeStyle = '#ffd34d'; g.stroke();
}
function attitude(g, x, y, R, pitch, roll) {
  g.save();
  g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.clip();
  g.translate(x, y);
  g.rotate(-roll * Math.PI / 180);
  const py = pitch * (R / 28);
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
  // 固定飞机符号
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
    let rel = (deg - hdg) * Math.PI / 180;
    const px = x + Math.sin(rel) * R * 0.68, py2 = y - Math.cos(rel) * R * 0.68;
    g.fillText(t, px, py2 + 4);
  }
  g.restore();
  g.beginPath(); g.moveTo(x, y - R - 2); g.lineTo(x - 5, y - R - 10); g.lineTo(x + 5, y - R - 10);
  g.closePath(); g.fillStyle = '#ffd34d'; g.fill();
}
function bar(g, x, y, w, h, frac, color) {
  g.fillStyle = '#232c36'; g.fillRect(x, y, w, h);
  g.fillStyle = color; g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
  g.strokeStyle = '#3d4a58'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
}
// 数值画在条内右端（白字带深色描边，任何填充比例下都可读）
function barVal(g, x, y, w, h, text) {
  g.font = 'bold 12px system-ui';
  g.textAlign = 'right';
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.65)';
  const tx = x + w - 4, ty = y + h - 3;
  g.strokeText(text, tx, ty);
  g.fillStyle = '#ffffff';
  g.fillText(text, tx, ty);
  g.textAlign = 'left';
}
function num(g, x, y, v, size) {
  g.fillStyle = '#ffffff'; g.font = `bold ${size}px system-ui`; g.textAlign = 'center';
  g.fillText(String(v), x, y);
}
function label(g, x, y, t) {
  g.fillStyle = '#8fa5ba'; g.font = '11px system-ui'; g.textAlign = 'center';
  g.fillText(t, x, y);
}
