// HENG FLIGHT SIMULATOR — 设置（本地持久化，带版本号与损坏兜底）
// 存档升级策略：读取时若版本低于当前，按字段清洗后写回；解析失败回退默认值，
// 不抛异常、不阻塞启动（浏览器清理 localStorage 后等同于首次运行）。
const KEY = 'hfs_settings';
const LEGACY_KEY = 'hfs_settings_v1';
const VERSION = 2;

const DEFAULTS = {
  version: VERSION,
  quality: 'medium',       // low | medium | high
  sensitivity: 1.0,        // 0.5 .. 1.8 触控/键盘灵敏度
  showGauges: true,
  sound: true,             // 音效（发动机/接地/按钮）
  alerts: true,            // 警报音（失速/起落架/低油量）
  units: 'imperial',       // imperial = kt/ft · metric = km/h/m
  assist: 1,               // 飞行辅助：0 关闭 / 1 标准 / 2 强
  stickSide: 'left',       // 摇杆位置：left | right
  invertPitch: false,      // 俯仰反向（个人习惯）
  camDefault: 0,           // 默认视角 0 座舱 / 1 追踪 / 2 自由
  debug: false,            // 调试数据面板（正式版默认关闭）
  deadzone: 0.08,          // 摇杆死区
  volume: 0.85,            // 主音量 0..1
};

function sanitize(obj) {
  const d = { ...DEFAULTS };
  if (!obj || typeof obj !== 'object') return d;
  for (const k of Object.keys(DEFAULTS)) {
    if (obj[k] === undefined) continue;
    if (typeof DEFAULTS[k] === 'number' && !Number.isFinite(obj[k])) continue;
    if (typeof DEFAULTS[k] === 'boolean' && typeof obj[k] !== 'boolean') continue;
    if (k === 'units' && !['imperial', 'metric'].includes(obj[k])) continue;
    if (k === 'quality' && !['low', 'medium', 'high'].includes(obj[k])) continue;
    if (k === 'stickSide' && !['left', 'right'].includes(obj[k])) continue;
    if (k === 'assist' && ![0, 1, 2].includes(obj[k])) continue;
    d[k] = obj[k];
  }
  d.version = VERSION;
  d.sensitivity = Math.min(1.8, Math.max(0.5, d.sensitivity));
  d.deadzone = Math.min(0.2, Math.max(0.02, d.deadzone));
  d.volume = Math.min(1, Math.max(0, Number.isFinite(d.volume) ? d.volume : 0.85));
  return d;
}

export function loadSettings() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { /* 隐私模式 / 被清理 */ }
  if (!raw) {
    try {
      const old = localStorage.getItem(LEGACY_KEY);      // 平滑迁移 V1 设置
      if (old) {
        const migrated = sanitize(JSON.parse(old));
        saveSettings(migrated);
        return migrated;
      }
    } catch { /* ignore */ }
    return { ...DEFAULTS };
  }
  try {
    const parsed = JSON.parse(raw);
    const clean = sanitize(parsed);
    if (clean.version !== parsed.version) saveSettings(clean);
    return clean;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...s, version: VERSION })); } catch { /* 存档不可写不阻塞游戏 */ }
}

// 画质 → 实际渲染参数（真实生效，非仅改文字）
// window 引用加 typeof 守卫：无 DOM 环境（Node 测试）调用不抛错（r23 N4）
const dpr = () => (typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1);
export function qualityParams(q) {
  // 低画质 far 16000：地形山体范围约 14.5 km，旧值 9000 会让山闪现（r23 N4）
  if (q === 'low') return { pixelRatio: 1, shadows: false, groundDetail: 0.5, far: 16000 };
  if (q === 'high') return { pixelRatio: Math.min(dpr(), 1.75), shadows: true, groundDetail: 1.5, far: 30000 };
  return { pixelRatio: Math.min(dpr(), 1.25), shadows: true, groundDetail: 1, far: 18000 };
}

export { DEFAULTS, VERSION };
