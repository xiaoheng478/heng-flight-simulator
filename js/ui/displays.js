// HENG FLIGHT SIMULATOR — A320 驾驶舱显示系统（PFD / ND / ECAM）
// =====================================================================
// 全部画面由真实飞行状态绘制：空速/高度/升降率/航向/迎角/过载/发动机/燃油/
// 起落架/襟翼/控制法则/告警，不生成任何随机或占位数字。
// 供 cockpit.js 每帧（限频）把 canvas 内容刷到 3D 显示屏纹理上。
// =====================================================================

const R2D = 180 / Math.PI;

function tape(ctx, x, y, w, h, value, step, label, opts = {}) {
  const { minor = 5, color = '#3ef08a', range = 60, unit = '' } = opts;
  ctx.save();
  ctx.fillStyle = 'rgba(10,16,22,0.92)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#5b6b76'; ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);
  const pxPerUnit = h / range;
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.textAlign = 'right';
  for (let v = Math.ceil((value - range / 2) / step) * step; v <= value + range / 2; v += step) {
    const yy = y + h / 2 - (v - value) * pxPerUnit;
    if (yy < y - 2 || yy > y + h + 2) continue;
    ctx.strokeStyle = '#4a5a66'; ctx.beginPath(); ctx.moveTo(x + w - 14, yy); ctx.lineTo(x + w, yy); ctx.stroke();
    if (Math.round(v / step) % 2 === 0) {
      ctx.fillStyle = '#9fb4c2';
      ctx.fillText(String(Math.round(v)), x + w - 18, yy + 8);
    }
  }
  // 当前值框
  ctx.fillStyle = color;
  ctx.fillRect(x - 4, y + h / 2 - 17, w + 8, 34);
  ctx.fillStyle = '#04140a';
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), x + w / 2, y + h / 2 + 9);
  ctx.save();
  ctx.fillStyle = '#9fb4c2'; ctx.font = '600 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label + unit, x + w / 2, y - 6);
  ctx.restore();
  ctx.restore();
}

// ---------------- PFD ----------------
export function drawPFD(ctx, W, H, d, st) {
  const cx = W / 2, cy = H / 2 + 18;
  const pitch = d.pitch || 0, roll = d.roll || 0;
  ctx.fillStyle = '#0a0f14'; ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-roll / R2D);
  const pxPerDeg = H * 0.9 / 40;
  const off = pitch * pxPerDeg;
  // 天空 / 地面
  ctx.fillStyle = '#2a6fb0'; ctx.fillRect(-W, -H * 2 + off, W * 2, H * 2);
  ctx.fillStyle = '#7a5a34'; ctx.fillRect(-W, off, W * 2, H * 2);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-W, off); ctx.lineTo(W, off); ctx.stroke();
  // 俯仰梯
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
  ctx.font = '600 14px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let p = -20; p <= 20; p += 5) {
    if (p === 0) continue;
    const yy = off - p * pxPerDeg;
    ctx.beginPath(); ctx.moveTo(-46, yy); ctx.lineTo(-26, yy); ctx.moveTo(26, yy); ctx.lineTo(46, yy); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(String(Math.abs(p)), -52, yy + 5);
    ctx.textAlign = 'left'; ctx.fillText(String(Math.abs(p)), 52, yy + 5);
  }
  ctx.restore();

  // 坡度指针
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#e8f0f6'; ctx.lineWidth = 2;
  for (const a of [-30, -20, -10, 10, 20, 30]) {
    const r0 = H * 0.40, r1 = a % 30 === 0 ? H * 0.455 : H * 0.43;
    const ang = (a - 90) / R2D;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
    ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
    ctx.stroke();
  }
  const rr = (roll - 90) / R2D;
  ctx.fillStyle = '#f2c94c';
  ctx.beginPath();
  ctx.moveTo(Math.cos(rr) * H * 0.38, Math.sin(rr) * H * 0.38);
  ctx.lineTo(Math.cos(rr + 0.04) * H * 0.44, Math.sin(rr + 0.04) * H * 0.44);
  ctx.lineTo(Math.cos(rr - 0.04) * H * 0.44, Math.sin(rr - 0.04) * H * 0.44);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // 飞机符号
  ctx.strokeStyle = '#000'; ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx - W * 0.18, cy); ctx.lineTo(cx - W * 0.12, cy);
  ctx.lineTo(cx - W * 0.12, cy + 14); ctx.lineTo(cx + W * 0.12, cy + 14); ctx.lineTo(cx + W * 0.12, cy);
  ctx.lineTo(cx + W * 0.18, cy);
  ctx.stroke();
  ctx.strokeStyle = '#f2c94c'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 7, 0, 6.283); ctx.fillStyle = '#000'; ctx.fill();

  // 空速带 / 高度带
  const spd = Math.round(d.iasKt || 0);
  tape(ctx, 6, 60, 92, H - 130, spd, 10, 'IAS', { range: 80, unit: ' kt' });
  const alt = Math.round((d.altFt || 0) / 20) * 20;
  tape(ctx, W - 100, 60, 92, H - 130, alt, 100, 'ALT', { range: 900, unit: ' ft', color: '#6ee0ff' });
  // VSI
  const vs = d.vsFpm || 0;
  ctx.fillStyle = '#0a1016'; ctx.fillRect(W - 108, H - 62, 100, 54);
  ctx.strokeStyle = '#5b6b76'; ctx.strokeRect(W - 108, H - 62, 100, 54);
  ctx.fillStyle = Math.abs(vs) > 1200 ? '#f2c94c' : '#9fb4c2';
  ctx.font = '700 20px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`${vs >= 0 ? '+' : ''}${Math.round(vs / 10) * 10}`, W - 58, H - 26);
  ctx.font = '600 12px system-ui, sans-serif'; ctx.fillStyle = '#7d8f9c';
  ctx.fillText('V/S fpm', W - 58, H - 68);

  // 航向窗
  ctx.fillStyle = '#0a1016'; ctx.fillRect(cx - 46, H - 46, 92, 40);
  ctx.strokeStyle = '#5b6b76'; ctx.strokeRect(cx - 46, H - 46, 92, 40);
  ctx.fillStyle = '#e8f0f6'; ctx.font = '700 22px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(d.heading || 0)).padStart(3, '0'), cx, H - 17);

  // FMA（顶部）：控制法则 + 保护状态
  ctx.fillStyle = 'rgba(6,12,18,0.9)'; ctx.fillRect(0, 0, W, 52);
  ctx.strokeStyle = '#33424e'; ctx.beginPath(); ctx.moveTo(0, 52); ctx.lineTo(W, 52); ctx.stroke();
  ctx.font = '600 15px system-ui, sans-serif'; ctx.textAlign = 'left';
  const law = d.law === 'normal' ? 'SPD | ALT | HDG' : d.law === 'alternate' ? 'ALT* | ALT' : 'DIRECT';
  ctx.fillStyle = d.law === 'normal' ? '#3ef08a' : '#f2c94c';
  ctx.fillText(law, 10, 22);
  ctx.fillStyle = '#9fb4c2';
  const prot = [d.protAlpha ? 'A PROT' : '', d.protLoad ? 'G PROT' : '', d.buffet > 0.05 ? 'STALL' : ''].filter(Boolean).join(' ');
  ctx.fillText(prot, 10, 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = d.stalled ? '#ff5252' : '#9fb4c2';
  ctx.fillText(d.stalled ? 'STALL' : (d.alphaHigh ? `AOA ${Math.round(d.alphaDeg)}°` : `AOA ${Math.round(d.alphaDeg)}°`), W - 10, 44);
  ctx.fillStyle = '#9fb4c2';
  ctx.fillText(`G ${(d.loadFactor || 0).toFixed(1)}`, W - 10, 22);
  // 速度趋势/失速色带（Vmin/VNE 标记）
  const vne = (st && st.ac ? st.ac.vneKt : 350);
  ctx.fillStyle = '#ff5252'; ctx.fillRect(6, 60, 92, 3);
  ctx.fillStyle = '#ff5252';
}

// ---------------- ND ----------------
export function drawND(ctx, W, H, d, st) {
  ctx.fillStyle = '#05090d'; ctx.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2 + 10, R = Math.min(W, H) * 0.40;
  const hdg = d.heading || 0;
  // 罗盘玫瑰
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-hdg / R2D);
  ctx.strokeStyle = '#33424e'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.stroke();
  ctx.font = '600 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  for (let a = 0; a < 360; a += 10) {
    const ang = (a - 90) / R2D;
    const big = a % 30 === 0;
    const r1 = R - (big ? 26 : 14);
    ctx.strokeStyle = big ? '#8fa5b4' : '#3d4d59';
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * R, Math.sin(ang) * R);
    ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
    ctx.stroke();
    if (big) {
      ctx.fillStyle = '#c8d8e4';
      ctx.fillText(String(a / 10 === 0 ? '360' : a / 10).padStart(2, '0'), Math.cos(ang) * (R - 44), Math.sin(ang) * (R - 44) + 5);
    }
  }
  // 机场/航路点（跑道入口方向）
  const threshold = { bearing: st && st.rwy ? st.rwy.headingDeg : hdg, distNm: st ? Math.abs(-st.pos.z) / 1852 : 0 };
  const brg = (threshold.bearing - hdg);
  const rr = R * Math.min(0.82, 0.15 + threshold.distNm / 6);
  const ang = (brg - 90) / R2D;
  ctx.fillStyle = '#6ee0ff';
  ctx.beginPath();
  ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  ctx.lineTo(Math.cos(ang) * rr - 8, Math.sin(ang) * rr - 14);
  ctx.lineTo(Math.cos(ang) * rr + 8, Math.sin(ang) * rr - 14);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // 飞机符号（固定朝上）
  ctx.strokeStyle = '#f2c94c'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 22); ctx.lineTo(cx, cy + 22);
  ctx.moveTo(cx - 18, cy + 4); ctx.lineTo(cx + 18, cy + 4);
  ctx.stroke();

  // 航迹线
  const trk = (d.trackDeg != null ? d.trackDeg : hdg);
  const rel = (trk - hdg) / R2D;
  ctx.strokeStyle = '#3ef08a'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(rel) * R * 0.9, cy - Math.cos(rel) * R * 0.9); ctx.stroke();
  ctx.setLineDash([]);

  // 顶部航向框与距离
  ctx.fillStyle = 'rgba(6,12,18,0.92)'; ctx.fillRect(cx - 44, 8, 88, 36);
  ctx.strokeStyle = '#33424e'; ctx.strokeRect(cx - 44, 8, 88, 36);
  ctx.fillStyle = '#e8f0f6'; ctx.font = '700 20px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(hdg)).padStart(3, '0'), cx, 33);
  ctx.font = '600 14px system-ui, sans-serif'; ctx.fillStyle = '#8fa5b4'; ctx.textAlign = 'left';
  ctx.fillText(`${st && st.ap ? st.ap.icao : '----'}  ${(threshold.distNm).toFixed(1)} NM`, 12, 26);
  ctx.fillText(`GS ${Math.round(d.gsKt || 0)} kt`, 12, 46);
  ctx.textAlign = 'right';
  ctx.fillText(`TRK ${String(Math.round(trk)).padStart(3, '0')}°`, W - 12, 26);
  ctx.fillText(`WPT ${st && st.rwy ? st.rwy.id : '--'}`, W - 12, 46);
  // 刻度圈角度标记
  ctx.fillStyle = '#6ee0ff'; ctx.fillText(`${((d.driftDeg || 0)).toFixed(0)}°`, W - 12, H - 14);
  ctx.textAlign = 'left'; ctx.fillStyle = '#8fa5b4'; ctx.fillText('DRIFT', 12, H - 14);
}

// ---------------- ECAM ----------------
export function drawECAM(ctx, W, H, d, st) {
  ctx.fillStyle = '#05090d'; ctx.fillRect(0, 0, W, H);
  ctx.font = '600 16px system-ui, sans-serif';
  const row = (label, value, y, color = '#e8f0f6', x = 10) => {
    ctx.textAlign = 'left'; ctx.fillStyle = '#8fa5b4'; ctx.fillText(label, x, y);
    ctx.textAlign = 'right'; ctx.fillStyle = color; ctx.fillText(value, W - 12, y);
  };
  const isJet = st && st.ac && st.ac.engineKind === 'jet';
  ctx.fillStyle = '#6ee0ff'; ctx.fillText(isJet ? 'ENGINE' : 'ENGINE', 10, 24);
  ctx.strokeStyle = '#22303a'; ctx.beginPath(); ctx.moveTo(10, 32); ctx.lineTo(W - 10, 32); ctx.stroke();
  if (isJet) {
    row('N1 %', `${(d.n1 || 0).toFixed(1)}`, 56, (d.n1 > 95 ? '#f2c94c' : '#e8f0f6'));
    row('EGT °C', `${Math.round(d.egtC || 0)}`, 80);
    row('FF kg/h', `${Math.round(d.ffKgH || 0)}`, 104);
  } else {
    row('RPM', `${Math.round(d.rpm || 0)}`, 56);
    row('EGT °C', `${Math.round(d.egtC || 0)}`, 80);
    row('FF kg/h', `${Math.round(d.ffKgH || 0)}`, 104);
  }
  row('THR %', `${Math.round((st && st._eo ? st._eo.thrust01 : 0) * 100)}`, 128, '#3ef08a');
  ctx.strokeStyle = '#22303a'; ctx.beginPath(); ctx.moveTo(10, 144); ctx.lineTo(W - 10, 144); ctx.stroke();

  ctx.fillStyle = '#6ee0ff'; ctx.fillText('FUEL', 10, 168);
  row('FOB kg', `${Math.round(d.fuelKg || 0)}`, 194);
  row('FUEL %', `${Math.round((d.fuelFrac || 0) * 100)}`, 218, d.fuelLow ? '#f2c94c' : '#e8f0f6');
  row('MASS kg', `${Math.round(d.massKg || 0)}`, 242);
  ctx.strokeStyle = '#22303a'; ctx.beginPath(); ctx.moveTo(10, 258); ctx.lineTo(W - 10, 258); ctx.stroke();

  ctx.fillStyle = '#6ee0ff'; ctx.fillText('CONFIG', 10, 282);
  const gearTxt = d.gearLocked === 'down' ? 'DOWN LOCK' : d.gearLocked === 'up' ? 'UP LOCK' : 'TRANSIT';
  row('GEAR', gearTxt, 306, d.gearLocked === 'transit' ? '#f2c94c' : '#3ef08a');
  row('FLAP', `${isJet && st.ac.flapMode === 'conf' ? 'CONF ' + (st.flapPos || 0).toFixed(0) : Math.round(d.flapDeg || 0) + '°'}`, 330);
  row('SPD BRK', d.speedbrake ? 'DEPLOYED' : 'STOW', 354, d.speedbrake ? '#f2c94c' : '#8fa5b4');
  row('LAW', d.lawLabel || '直接法则', 378, d.law === 'normal' ? '#3ef08a' : '#f2c94c');

  // 告警行
  const warn = [];
  if (d.stalled) warn.push('STALL');
  if (d.gearWarn) warn.push('GEAR');
  if (d.excessLoad) warn.push('OVERLOAD');
  if (d.vfeOver) warn.push('FLAP OVSPD');
  if (d.fuelLow) warn.push('LOW FUEL');
  ctx.fillStyle = warn.length ? '#ff5252' : '#3ef08a';
  ctx.textAlign = 'center';
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText(warn.length ? '⚠ ' + warn.join('  ') : 'NO WARNING', W / 2, H - 12);
}
