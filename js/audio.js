// HENG FLIGHT SIMULATOR — 音效与警报音（WebAudio 合成，无外部音频文件）
// 音效：发动机低频轰鸣（活塞=锯齿波，喷气=带通噪声）、接地撞击声、按钮反馈。
// 警报音：失速（快节奏双音）、起落架警告（慢节奏单音）、燃油不足（长单音）。
// 全部由 settings.sound / settings.alerts 两个开关独立控制。
export function createAudio() {
  let ctx = null, master = null;
  let engineOsc = null, engineGain = null, jetNoise = null, jetFilter = null;
  let kind = null;                  // 'piston' | 'jet'：当前音源对应的机型类型
  let enabled = true, alerts = true, started = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    } catch { ctx = null; }
    return ctx;
  }

  // 停机并释放当前发动机音源（换机型时必须重建，否则以 C172 的音色飞 737）
  function teardownEngine() {
    try { if (engineOsc) { engineOsc.stop(); engineOsc.disconnect(); } } catch (e) { /* 已停止 */ }
    try { if (jetNoise) { jetNoise.stop(); jetNoise.disconnect(); } } catch (e) { /* 已停止 */ }
    try { if (jetFilter) jetFilter.disconnect(); } catch (e) { /* 已断开 */ }
    try { if (engineGain) engineGain.disconnect(); } catch (e) { /* 已断开 */ }
    engineOsc = null; jetNoise = null; jetFilter = null; engineGain = null; kind = null;
  }

  function ensureEngine(isJet) {
    const c = ensure();
    if (!c) return;
    if (engineGain && kind === (isJet ? 'jet' : 'piston')) return;
    if (engineGain) teardownEngine();
    engineGain = c.createGain();
    engineGain.gain.value = 0;
    engineGain.connect(master);
    if (isJet) {
      // 喷气：白噪声经带通，模拟风扇宽带噪声
      const len = c.sampleRate * 2;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      jetNoise = c.createBufferSource();
      jetNoise.buffer = buf; jetNoise.loop = true;
      jetFilter = c.createBiquadFilter();
      jetFilter.type = 'bandpass'; jetFilter.frequency.value = 900; jetFilter.Q.value = 0.7;
      jetNoise.connect(jetFilter); jetFilter.connect(engineGain);
      jetNoise.start();
      kind = 'jet';
    } else {
      engineOsc = c.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 70;
      engineOsc.connect(engineGain);
      engineOsc.start();
      kind = 'piston';
    }
  }

  function forearm() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  // 每帧更新：音量/音高跟随发动机转速与油门
  function update(ac, d, dt = 1 / 60) {
    if (!started) return;
    if (!enabled) { if (engineGain) engineGain.gain.value = 0; return; }
    ensureEngine(ac.engineKind === 'jet');
    if (!ctx || !engineGain) return;
    const run = d.engineRunning ? 1 : 0;
    const lvl = run * (0.06 + 0.20 * Math.min(1, (d.rpm || d.n1 * 20) / (ac.maxRpm || 100)));
    engineGain.gain.value = Math.max(0, Math.min(0.3, lvl));
    if (engineOsc) engineOsc.frequency.value = 62 + (d.rpm || 0) * 0.055;
    if (jetFilter) jetFilter.frequency.value = 600 + (d.n1 || 0) * 11;
    alertTick(d, dt);
  }

  let alertT = 0;
  function alertTick(d, dt) {
    if (!alerts) return;
    alertT += Number.isFinite(dt) ? Math.min(dt, 0.1) : 0.016;
    if (d.stalled) { if (alertT > 0.22) { alertT = 0; beep(880, 0.1, 0.5); beep(660, 0.1, 0.5, 0.12); } }
    else if (d.gearWarn) { if (alertT > 1.0) { alertT = 0; beep(520, 0.22, 0.4); } }
    else if (d.fuelLow) { if (alertT > 2.4) { alertT = 0; beep(440, 0.5, 0.35); } }
  }

  function beep(freq, dur, vol, delay = 0) {
    if (!enabled || !alerts) return;
    const c = ensure(); if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = 'square'; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  // 接地：短促的低频撞击 + 噪声
  function touchdown(sinkMs = 2) {
    if (!enabled) return;
    const c = ensure(); if (!c) return;
    const vol = Math.max(0.05, Math.min(0.32, sinkMs / 12));
    const len = Math.floor(c.sampleRate * 0.18);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = c.createBufferSource(); src.buffer = buf;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = c.createGain(); g.gain.value = vol;
    src.connect(lp); lp.connect(g); g.connect(master);
    src.start();
    beep(120, 0.12, vol * 0.7);
  }

  function click() { if (enabled) beep(1320, 0.03, 0.12); }

  function set({ sound, alert } = {}) {
    if (typeof sound === 'boolean') enabled = sound;
    if (typeof alert === 'boolean') alerts = alert;
    if (!enabled && engineGain) engineGain.gain.value = 0;
  }

  function start() {
    started = true;
    const c = ensure();
    if (c) forearm();
  }
  function dispose() {
    started = false;
    teardownEngine();
    if (ctx && ctx.state === 'running') ctx.suspend();
  }

  return { update, touchdown, click, set, start, dispose };
}
