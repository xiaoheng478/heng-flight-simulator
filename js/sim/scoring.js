// HENG FLIGHT SIMULATOR — 飞行评分（规则公开，见游戏内说明与 README）
// 基础分 100，按本次飞行真实记录扣分：
// - 坠毁：直接判定失败，0 分。
// - 接地垂直速度：≤1.0 m/s 不扣；1.0-2.0 每 0.1 扣 1 分（上限 10）；
//   2.0-3.2 每 0.1 扣 2 分（上限再 24）；>3.2 重着陆固定扣 40。
// - 跑道中心线偏差：≤5 m 不扣；每多 1 m 扣 0.8 分（上限 20）；
//   偏出跑道（|偏差| > 跑道宽度/2）扣 25。
// - 接地速度偏差：|接地速度 - Vref| ≤ 10 kt 不扣；每多 1 kt 扣 0.5 分（上限 15）。
// - 失速事件：每次扣 5 分（上限 15）。超速（超过 VNE）：扣 10 分。
// - 机腹着陆（未放起落架）：扣 30 分。重着陆损伤：扣 15 分（与接地速度扣分可叠加）。
// - 过载超限（任一时刻法向过载超过机型结构限制）：扣 8 分。
// - 接地过载 > 2.0 g：每多 0.1 g 扣 1 分（上限 10）。
// - 着陆滑跑超过手册参考 1.8 倍：扣 5 分；襟翼超速（超过 VFE）：扣 6 分。
// - 未完成着陆（未接地或未停稳）：最高 40 分。
export function scoreFlight(st, stopped) {
  const s = st.stats;
  const items = [];
  if (st.crashed) {
    return { score: 0, grade: '坠毁', success: false, items: [{ label: '坠毁', delta: -100, note: st.crashReason }] };
  }
  let score = 100;
  const td = s.touchdown;
  if (!td || !stopped) {
    return { score: Math.min(40, Math.round(score * 0.4)), grade: '未完成', success: false, items: [{ label: '未完成完整着陆流程', delta: 0, note: '未接地或未停稳即结束' }] };
  }
  const sink = td.sinkMs;
  let sinkPenalty = 0;
  if (sink <= 1.0) sinkPenalty = 0;
  else if (sink <= 2.0) sinkPenalty = Math.min(10, (sink - 1.0) * 10);
  else if (sink <= 3.2) sinkPenalty = 10 + Math.min(24, (sink - 2.0) * 20);
  else sinkPenalty = 40;
  if (sinkPenalty > 0) items.push({ label: `接地垂直速度 ${sink.toFixed(1)} m/s`, delta: -Math.round(sinkPenalty) });
  score -= sinkPenalty;

  const halfW = st.rwy.widthM / 2;
  const dev = Math.abs(td.latDevM);
  let devPenalty = 0;
  if (dev > halfW) devPenalty = 25;
  else if (dev > 5) devPenalty = Math.min(20, (dev - 5) * 0.8);
  if (devPenalty > 0) items.push({ label: `中心线偏差 ${dev.toFixed(0)} m`, delta: -Math.round(devPenalty) });
  score -= devPenalty;

  const spdDev = Math.abs(td.speedKt - st.ac.vrefKt);
  let spdPenalty = 0;
  if (spdDev > 10) spdPenalty = Math.min(15, (spdDev - 10) * 0.5);
  if (spdPenalty > 0) items.push({ label: `接地速度 ${td.speedKt.toFixed(0)} kt（参考 ${st.ac.vrefKt} kt）`, delta: -Math.round(spdPenalty) });
  score -= spdPenalty;

  if (s.stallEvents > 0) {
    const p = Math.min(15, s.stallEvents * 5);
    items.push({ label: `失速事件 ${s.stallEvents} 次`, delta: -p });
    score -= p;
  }
  if (s.overspeed) { items.push({ label: '飞行中超过最大速度 (VNE)', delta: -10 }); score -= 10; }
  if (st.gearUpLanding) { items.push({ label: '未放起落架着陆', delta: -30 }); score -= 30; }
  if (st.damaged) { items.push({ label: '飞机损伤（重着陆/过载）', delta: -15 }); score -= 15; }
  if (s.excessLoad) { items.push({ label: `过载超限（最大 ${(s.maxLoadFactor || 0).toFixed(1)} g）`, delta: -8 }); score -= 8; }
  // 着陆滑跑明显超过手册参考（1.8 倍）＝没控制好减速/进场太快
  const refLdg = st.ac.landingRollM || 0;
  if (refLdg > 0 && (s.landingRollDistanceM || 0) > refLdg * 1.8) {
    items.push({ label: `着陆滑跑 ${Math.round(s.landingRollDistanceM)} m（参考 ${refLdg} m）`, delta: -5 });
    score -= 5;
  }
  // 襟翼超速：真实会造成襟翼结构损伤
  if (s.flapOverspeed) { items.push({ label: '襟翼超速（超过 VFE）', delta: -6 }); score -= 6; }
  const tdnz = td.nz || 0;
  if (tdnz > 2.0) {
    const p = Math.min(10, (tdnz - 2.0) * 10);
    items.push({ label: `接地过载 ${tdnz.toFixed(1)} g`, delta: -Math.round(p) });
    score -= p;
  }

  score = Math.max(0, Math.round(score));
  const grade = score >= 90 ? '优秀' : score >= 75 ? '良好' : score >= 60 ? '合格' : '需加强';
  if (items.length === 0) items.push({ label: '全程无扣分项', delta: 0 });
  return { score, grade, success: true, items };
}
