// HENG FLIGHT SIMULATOR — 设置（本地持久化）
const KEY = 'hfs_settings_v1';
const DEFAULTS = {
  quality: 'medium',       // low | medium | high
  sensitivity: 1.0,        // 0.5 .. 1.8 触控/键盘灵敏度
  showGauges: true,
  sound: true,             // 音效（发动机/接地/按钮）
  alerts: true,            // 警报音（失速/起落架/低油量）
  units: 'imperial',       // imperial = kt/ft · metric = km/h/m
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { return { ...DEFAULTS }; }
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

// 画质 → 实际渲染参数（真实生效，非仅改文字）
export function qualityParams(q) {
  if (q === 'low') return { pixelRatio: 1, shadows: false, groundDetail: 0.5, far: 9000 };
  if (q === 'high') return { pixelRatio: Math.min(window.devicePixelRatio || 1, 2), shadows: true, groundDetail: 1.5, far: 30000 };
  return { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5), shadows: true, groundDetail: 1, far: 18000 };
}
