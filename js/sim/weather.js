// HENG FLIGHT SIMULATOR — 天气系统
// 天气不只是视觉：风直接进入飞行动力学（地速=空速矢量+风矢量，侧风影响地面轨迹与着陆），
// 阵风造成空速波动；雨天降低能见度（雾效）并略微增加阻力（机体积水近似，建模为 CD +4%）。

export const WEATHER_PRESETS = [
  { id: 'clear',   name: '晴天', windKt: 3,  gustKt: 0,  visKm: 30, cdFactor: 1.0,  rain: 0 },
  { id: 'cloudy',  name: '多云', windKt: 8,  gustKt: 3,  visKm: 20, cdFactor: 1.0,  rain: 0 },
  { id: 'overcast',name: '阴天', windKt: 12, gustKt: 5,  visKm: 12, cdFactor: 1.0,  rain: 0 },
  { id: 'rain',    name: '雨天', windKt: 15, gustKt: 7,  visKm: 5,  cdFactor: 1.04, rain: 1 },
  { id: 'fog',     name: '雾',   windKt: 4,  gustKt: 0,  visKm: 1.2, cdFactor: 1.0, rain: 0 },
];

export const TIME_PRESETS = [
  { id: 'day',   name: '白天' },
  { id: 'dusk',  name: '黄昏' },
  { id: 'night', name: '夜晚' },
];

export function getWeather(id) {
  return WEATHER_PRESETS.find(w => w.id === id) || WEATHER_PRESETS[0];
}

// 当前风（含阵风的时间变化）：windFromDeg 为风的来向（气象约定），返回风速 m/s 与来向
export function windAt(preset, windDirDeg, tSec) {
  let spd = preset.windKt;
  if (preset.gustKt > 0) {
    const g = Math.sin(tSec * 0.5) * 0.5 + Math.sin(tSec * 1.37 + 1.7) * 0.35 + Math.sin(tSec * 0.11 + 0.4) * 0.4;
    spd += preset.gustKt * Math.max(0, g);
  }
  return { speedMs: spd * 0.514444, fromDeg: windDirDeg };
}

// 风矢量（世界坐标：x=东， z=南；风吹向 = 来向+180°）
export function windVector(preset, windDirDeg, tSec) {
  const { speedMs, fromDeg } = windAt(preset, windDirDeg, tSec);
  const toRad = (fromDeg + 180) * Math.PI / 180;
  // 航向角约定：0=北(-z)，90=东(+x)。吹向角 toRad 同约定。
  return { x: Math.sin(toRad) * speedMs, z: -Math.cos(toRad) * speedMs, speedMs, fromDeg };
}
