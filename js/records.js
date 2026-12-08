// HENG FLIGHT SIMULATOR — 飞行记录（浏览器本地存储）
// 数据结构版本化，便于未来升级云端账号系统时迁移。
const KEY = 'hfs_records_v1';

export function loadRecords() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data.records) ? data.records : [];
  } catch { return []; }
}

export function saveRecord(rec) {
  const records = loadRecords();
  rec.id = 'f' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  records.unshift(rec);
  try { localStorage.setItem(KEY, JSON.stringify({ version: 1, records: records.slice(0, 200) })); } catch { /* 存储满时静默降级 */ }
  return rec;
}

export function deleteRecord(id) {
  const records = loadRecords().filter(r => r.id !== id);
  try { localStorage.setItem(KEY, JSON.stringify({ version: 1, records })); } catch { /* ignore */ }
}

export function clearRecords() {
  try { localStorage.setItem(KEY, JSON.stringify({ version: 1, records: [] })); } catch { /* ignore */ }
}

export function buildRecord(st, result) {
  const s = st.stats;
  return {
    aircraftId: st.ac.id, aircraftName: st.ac.name,
    airportId: st.ap.id, airportName: st.ap.name, icao: st.ap.icao, runwayId: st.rwy.id,
    startAt: st._startWall || null, endAt: new Date().toISOString(),
    durationSec: Math.round(s.totalTime),
    distanceKm: Math.round(s.distanceM / 100) / 10,
    maxAltM: Math.round(s.maxAltMsl), maxSpeedKt: Math.round(s.maxSpeedKt),
    fuelRemainKg: Math.round(st.eng.fuelKg),
    touchdown: s.touchdown ? {
      sinkMs: Math.round(s.touchdown.sinkMs * 10) / 10,
      speedKt: Math.round(s.touchdown.speedKt),
      latDevM: Math.round(s.touchdown.latDevM),
    } : null,
    success: result.success, score: result.score, grade: result.grade,
    crashed: st.crashed, crashReason: st.crashReason || '',
    events: s.events.map(e => e.text),
  };
}
