// HENG FLIGHT SIMULATOR — 音频单测（r22 新增）
// 用假 WebAudio 验证两条：
//   H1：采样异步加载完成后，循环音必须从首帧的合成噪声重建为真实采样；
//   M4：d.n1 按百分比解释——部分 N1（如 20%）时播放速率不能被顶满。
// 运行：node tests/audio.test.mjs

let pass = 0, fail = 0;
function report(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${detail}`); }
}

// ---- 假 WebAudio：只实现 audio.js 用到的接口，记录建过的源与参数调用 ----
class FakeParam {
  constructor(v = 0) { this.value = v; this.calls = []; }
  setTargetAtTime(v) { this.calls.push(v); this.value = v; }
  setValueAtTime(v) { this.value = v; }
  linearRampToValueAtTime(v) { this.value = v; }
}
class FakeGain {
  constructor() { this.gain = new FakeParam(0); }
  connect() {} disconnect() {}
}
class FakeFilter {
  constructor() { this.type = ''; this.frequency = new FakeParam(0); this.Q = new FakeParam(0); }
  connect() {} disconnect() {}
}
class FakeSource {
  constructor() {
    this.buffer = null; this.loop = false;
    this.playbackRate = new FakeParam(1);
    this.stopped = false;
  }
  connect() {} disconnect() {}
  start() {} stop() { this.stopped = true; }
}
class FakeAC {
  constructor() {
    this.state = 'running'; this.sampleRate = 44100; this.currentTime = 0;
    this.destination = {}; this.sources = [];
    FakeAC.instance = this;
  }
  createGain() { return new FakeGain(); }
  createBiquadFilter() { return new FakeFilter(); }
  createBuffer(ch, len) { return { __synthetic: true, getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  decodeAudioData(arr, ok) { const b = { __decoded: true }; queueMicrotask(() => ok && ok(b)); }
  resume() {} suspend() {}
}
globalThis.window = { AudioContext: FakeAC };
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });

const { createAudio } = await import('../js/audio.js');

console.log('[1] 采样就绪后重建循环音（H1）+ N1 百分比口径（M4）');
const audio = createAudio();
audio.start();
const ctx = FakeAC.instance;
report('AudioContext 已创建', !!ctx);
const ac = { engineKind: 'jet' };
const d = {
  gsKt: 0, onGround: true, brake: false, reverse: false, engineRunning: true,
  n1: 20, rpm: 0, ias: 0, gearTarget: 1, flapTarget: 0, altAgl: 1000, vsMs: 0,
  stalled: false, gearWarn: false, fuelLow: false,
};
// 第一帧：采样还在 loading，buffers 为空 → 只能用合成噪声建 engine 循环
audio.update(ac, d);
const bufUse = new Map();
for (const s of ctx.sources) if (s.buffer) bufUse.set(s.buffer, (bufUse.get(s.buffer) || 0) + 1);
const synthEngine = ctx.sources.find(s => s.loop && s.buffer && s.buffer.__synthetic && bufUse.get(s.buffer) === 1);
report('加载中先用合成噪声建发动机循环', !!synthEngine);
report('加载中还没有任何解码采样在播', !ctx.sources.some(s => s.buffer && s.buffer.__decoded));

// 等采样全部解码完成
for (let i = 0; i < 500 && audio.loaded !== 'ready'; i++) await new Promise(r => setTimeout(r, 2));
report('采样加载完成（loadState=ready）', audio.loaded === 'ready', `loaded=${audio.loaded}`);

// 再来一帧：应整组重建，真实采样上场，旧合成源被停掉
const mark = ctx.sources.length;
audio.update(ac, d);
const newSources = ctx.sources.slice(mark);
const realEngine = newSources.find(s => s.loop && s.buffer && s.buffer.__decoded);
report('就绪后发动机循环换成真实采样', !!realEngine);
report('旧合成发动机源已被停掉', !!synthEngine && synthEngine.stopped === true);
// M4：n1=20（%）时喷气播放速率 = 0.82 + 0.62×(20/98) ≈ 0.947；
// 若再 ×100 会被钳到满值，速率会顶到 0.82+0.62 = 1.44
const rateCalls = realEngine ? realEngine.playbackRate.calls : [];
const lastRate = rateCalls[rateCalls.length - 1];
report('部分 N1 播放速率按百分比计算（≈0.947，未顶满）',
  typeof lastRate === 'number' && Math.abs(lastRate - 0.9465) < 0.02 && lastRate < 1.2,
  `rate=${lastRate}`);

console.log('[2] 活塞机转速折算（M4 残留）：半转速播放速率不顶格');
const audio2 = createAudio();
audio2.start();
const ctx2 = FakeAC.instance;
const acP = { engineKind: 'piston', maxRpm: 2700 };
const dP = { ...d, n1: 0, rpm: 1350 };   // 半转速：1350 / 2700 = 50%
audio2.update(acP, dP);
const rates2 = ctx2.sources.flatMap(s => s.playbackRate.calls);
const lastRate2 = rates2[rates2.length - 1];
// n1 等效 = 50 → 活塞速率 = 0.70 + 0.55×(50/100) = 0.975；
// 旧代码把原始 RPM 1350 钳到 110，速率会顶到 0.70+0.55 = 1.25
report('活塞半转速播放速率 ≈0.975（中段，未顶格）',
  typeof lastRate2 === 'number' && Math.abs(lastRate2 - 0.975) < 0.02 && lastRate2 < 1.2,
  `rate=${lastRate2}`);

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
