// HENG FLIGHT SIMULATOR — AudioManager V2.1
// =====================================================================
// 采样引擎：真实航空录音（全部 CC0，来源与授权见 ASSETS_AUDIO_LICENSE.md）
//   engine_jet_loop.mp3  喷气发动机稳态（油门/转速 → 增益 + 播放速率）
//   engine_spool.mp3     启动升转（单次，与发动机启动时序同步）
//   wind_loop.mp3        风噪（随空速变化）
//   cabin_loop.mp3       轻型机舱内环境（仅 C172）
//   gear_up / gear_down  起落架收放机构（与 3D 收放动画同一条时间轴触发）
//   touchdown_cabin.mp3  接地瞬间（与物理 touchdown 事件同步）
//   gpws_warn.mp3        下沉率告警语音
// 合成音只保留"警报 beep / 按钮反馈 / 撞击低频"这类无法用录音对齐的信号。
// 移动端 AudioContext 需用户手势解锁 → start()/click() 里 resume()。
// =====================================================================
const FILES = {
  engineJet: 'assets/audio/engine_jet_loop.mp3',
  engineSpool: 'assets/audio/engine_spool.mp3',
  wind: 'assets/audio/wind_loop.mp3',
  cabin: 'assets/audio/cabin_loop.mp3',
  gearUp: 'assets/audio/gear_up.mp3',
  gearDown: 'assets/audio/gear_down.mp3',
  touchdown: 'assets/audio/touchdown_cabin.mp3',
  gpws: 'assets/audio/gpws_warn.mp3',
};

export function createAudio() {
  let ctx = null, master = null;
  let enabled = true, alerts = true, started = false, volume = 0.85;
  const buffers = {};            // name -> AudioBuffer
  let loadState = 'idle';        // idle | loading | ready | failed
  let engineNode = null, engineKind = null;
  let windNode = null, cabinNode = null;
  let loopsKey = null;   // 已建循环音的 (机型|采样加载状态)，任一变化都要重建
  let spatial = 0;               // 0 = 外部视角，1 = 驾驶舱
  let lastGearTarget = 1;
  let lastGpwsAt = 0;
  // V4.0 程序化分层音（无现成 CC0 采样，用噪声整形合成，状态驱动）：
  // 轮胎滚动 / 刹车尖啸 / 反推轰鸣 / 襟翼伺服
  let tireNode = null, brakeNode = null, revNode = null, noiseBuf = null, lastFlapTarget = 0;

  function getNoiseBuf(c) {
    if (noiseBuf) return noiseBuf;
    const len = c.sampleRate * 2;
    noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  function noiseLayer(filterType, freq, q) {
    const c = ensure(); if (!c) return null;
    const src = c.createBufferSource();
    src.buffer = getNoiseBuf(c); src.loop = true;
    const f = c.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
    return { src, gain: g, filter: f };
  }
  function buildLayers() {
    if (tireNode) return;
    tireNode = noiseLayer('lowpass', 420, 0.6);
    brakeNode = noiseLayer('bandpass', 2600, 9);
    revNode = noiseLayer('bandpass', 260, 0.8);
  }
  function servoBurst() {
    const c = ensure(); if (!c || !enabled) return;
    const src = c.createBufferSource();
    src.buffer = getNoiseBuf(c);
    const f = c.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(500, c.currentTime);
    f.frequency.linearRampToValueAtTime(240, c.currentTime + 0.8);
    const g = c.createGain();
    g.gain.setValueAtTime(0.10, c.currentTime);
    g.gain.linearRampToValueAtTime(0, c.currentTime + 0.85);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(); src.stop(c.currentTime + 0.9);
  }

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    } catch { ctx = null; }
    return ctx;
  }

  // 异步加载真实录音；失败项回落到合成音，绝不阻塞飞行
  async function loadSamples() {
    const c = ensure();
    if (!c || loadState === 'loading' || loadState === 'ready') return;
    loadState = 'loading';
    let ok = 0;
    await Promise.all(Object.entries(FILES).map(async ([k, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('http ' + res.status);
        const arr = await res.arrayBuffer();
        buffers[k] = await new Promise((resolve, reject) => {
          const p = c.decodeAudioData(arr, resolve, reject);
          if (p && p.then) p.then(resolve, reject);
        });
        ok++;
      } catch (e) { console.warn('[audio] 素材加载失败', k, e && e.message); }
    }));
    loadState = ok > 0 ? 'ready' : 'failed';
  }

  function loopFrom(buffer, gainVal) {
    const c = ensure(); if (!c || !buffer) return null;
    const src = c.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const g = c.createGain(); g.gain.value = gainVal;
    src.connect(g); g.connect(master);
    try { src.start(); } catch (e) { /* 已启动 */ }
    return { src, gain: g };
  }
  function stopLoop(node) {
    if (!node) return;
    try { node.src.stop(); node.src.disconnect(); } catch (e) { /* 已停止 */ }
    try { node.gain.disconnect(); } catch (e) { /* 已断开 */ }
  }

  function playOnce(name, { gain = 1, rate = 1, delay = 0 } = {}) {
    const c = ensure(); if (!c || !buffers[name]) return false;
    const src = c.createBufferSource();
    src.buffer = buffers[name];
    src.playbackRate.value = rate;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(master);
    src.start(c.currentTime + delay);
    return true;
  }

  function buildLoops(isJet) {
    const c = ensure(); if (!c) return;
    // 重建键 = 机型 + 采样加载状态：首帧采样还没解码完时只能用合成噪声建
    // engineNode，那时若只按机型判重，loadState 变 ready 后真实采样永远
    // 换不上（wind/cabin 也同帧定型为 null）。键变化就整组停掉重建（r22 修复 H1）。
    const kind = isJet ? 'jet' : 'piston';
    const key = kind + '|' + loadState;
    if (engineNode && loopsKey === key) return;
    stopLoop(engineNode); engineNode = null;
    stopLoop(windNode); windNode = null;
    stopLoop(cabinNode); cabinNode = null;
    loopsKey = key;
    engineKind = kind;
    if (isJet && buffers.engineJet) {
      engineNode = loopFrom(buffers.engineJet, 0);
    } else {
      // 素材未加载成功 / 活塞机：合成噪声兜底
      const len = c.sampleRate * 2;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      engineNode = loopFrom(buf, 0);
      if (engineNode) {
        const f = c.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = isJet ? 900 : 220; f.Q.value = 0.7;
        engineNode.src.disconnect(); engineNode.src.connect(f);
        f.connect(engineNode.gain);
      }
    }
    windNode = buffers.wind ? loopFrom(buffers.wind, 0) : null;
    cabinNode = (!isJet && buffers.cabin) ? loopFrom(buffers.cabin, 0) : null;
  }

  // 主循环调用：所有增益都从同一份飞行数据来
  function update(ac, d, dt = 1 / 60) {
    if (!started) return;
    const c = ensure();
    if (!c) return;
    if (loadState === 'idle') loadSamples();
    if (!enabled) {
      if (engineNode) engineNode.gain.gain.value = 0;
      if (windNode) windNode.gain.gain.value = 0;
      if (cabinNode) cabinNode.gain.gain.value = 0;
      return;
    }
    const isJet = ac.engineKind === 'jet';
    buildLoops(isJet);
    buildLayers();
    // V4.0 分层音：轮胎滚动（地速驱动）/ 刹车尖啸 / 反推轰鸣
    if (tireNode) {
      const gs = Math.abs(d.gsKt || 0);
      const tg = (d.onGround && gs > 2) ? Math.min(0.30, gs / 150 * 0.30) * (spatial ? 1 : 0.65) : 0;
      tireNode.gain.gain.setTargetAtTime(tg, c.currentTime, 0.12);
      tireNode.filter.frequency.setTargetAtTime(300 + gs * 3.2, c.currentTime, 0.2);
    }
    if (brakeNode) {
      const gs = Math.abs(d.gsKt || 0);
      const bg = (d.onGround && d.brake && gs > 12) ? 0.045 : 0;
      brakeNode.gain.gain.setTargetAtTime(bg, c.currentTime, 0.08);
    }
    if (revNode) {
      const rg = (d.reverse && d.engineRunning) ? 0.20 * (spatial ? 1 : 0.75) : 0;
      revNode.gain.gain.setTargetAtTime(rg, c.currentTime, 0.25);
    }
    // 襟翼伺服：目标档位变化时触发
    const ft = d.flapTarget != null ? d.flapTarget : lastFlapTarget;
    if (ft !== lastFlapTarget) { lastFlapTarget = ft; servoBurst(); }

    const running = d.engineRunning ? 1 : 0;
    // d.n1 的单位就是百分比（fdm 由 engine.n1Pct 直传，如 104 表示 104%），
    // 直接按百分比用；下方 n1/95、n1/98 的归一本来就是按百分比尺度写的。
    // 活塞机 n1 恒为 0，改按转速比折算百分比：旧回退把原始 RPM（约 2400）
    // 直接当百分比钳到 110，C172 发动机声永远满负荷（r23 修复 M4 残留）。
    const n1 = Math.max(0, Math.min(110, isJet
      ? ((d.n1 || 0) || (d.rpm || 0))
      : ((d.rpm || 0) / (ac.maxRpm || 2700)) * 100));
    const spool = running * (0.2 + 0.8 * Math.min(1, n1 / 95));
    const se = spatial ? 1 : 0.82;                 // 驾驶舱内更近
    if (engineNode) {
      const target = running * (0.10 + 0.40 * spool) * se;
      engineNode.gain.gain.setTargetAtTime(target, c.currentTime, 0.18);
      const rate = isJet ? 0.82 + 0.62 * Math.min(1, n1 / 98) : 0.70 + 0.55 * Math.min(1, n1 / 100);
      try { engineNode.src.playbackRate.setTargetAtTime(rate, c.currentTime, 0.25); } catch (e) { /* ignore */ }
    }
    if (windNode) {
      const ias = Math.abs(d.ias || 0);
      const w = Math.min(1, Math.max(0, (ias - 40) / 220)) * (spatial ? 0.5 : 0.36);
      windNode.gain.gain.setTargetAtTime(w, c.currentTime, 0.3);
    }
    if (cabinNode) cabinNode.gain.gain.setTargetAtTime(running ? (0.16 + 0.3 * spool) : 0.04, c.currentTime, 0.3);

    // 起落架：目标位切换的那一刻触发机构音（与 3D 收放动画同一时间轴）
    const gt = d.gearTarget != null ? d.gearTarget : lastGearTarget;
    if (gt !== lastGearTarget) {
      lastGearTarget = gt;
      const down = gt >= 1;
      if (!playOnce(down ? 'gearDown' : 'gearUp', { gain: spatial ? 0.9 : 0.6 })) beep(220, 0.12, 0.25);
    }
    // 下沉率告警（GPWS "Terrain Warn" 片段）：低高度 + 明显下沉时
    const now = c.currentTime;
    if (alerts && d.altAgl < 320 && (d.vsMs || 0) < -4.6 && now - lastGpwsAt > 2.6) {
      lastGpwsAt = now;
      if (!playOnce('gpws', { gain: 0.85 })) beep(720, 0.5, 0.3);
    }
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

  // 接地：真实舱内接地录音 + 低频撞击（合成），按下沉率调音量
  function touchdown(sinkMs = 2) {
    if (!enabled) return;
    const c = ensure(); if (!c) return;
    const vol = Math.max(0.08, Math.min(0.55, sinkMs / 10));
    const played = playOnce('touchdown', { gain: vol, rate: 1.0 });
    const len = Math.floor(c.sampleRate * 0.16);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = c.createBufferSource(); src.buffer = buf;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = c.createGain(); g.gain.value = vol * 0.6;
    src.connect(lp); lp.connect(g); g.connect(master); src.start();
    if (!played) beep(120, 0.12, vol * 0.6);
  }

  // 发动机启动/关车事件：一次升转机械声（与 engine.js 启动时序对齐）
  function engineStart() { if (enabled) playOnce('engineSpool', { gain: 0.9, rate: 1.0 }); }
  function engineStop() { if (enabled) beep(180, 0.35, 0.2); }
  function click() { if (enabled) beep(1320, 0.03, 0.12); }

  function set({ sound, alert, volume: v } = {}) {
    if (typeof sound === 'boolean') enabled = sound;
    if (typeof alert === 'boolean') alerts = alert;
    if (typeof v === 'number' && Number.isFinite(v)) {
      volume = Math.min(1, Math.max(0, v));
      if (master) master.gain.value = volume;
    }
    if (!enabled) {
      if (engineNode) engineNode.gain.gain.value = 0;
      if (windNode) windNode.gain.gain.value = 0;
      if (cabinNode) cabinNode.gain.gain.value = 0;
    }
  }

  function setSpatial(inCockpit) { spatial = inCockpit ? 1 : 0; }

  function start() {
    started = true;
    const c = ensure();
    if (c) { if (c.state === 'suspended') c.resume(); loadSamples(); }
  }
  function dispose() {
    started = false;
    stopLoop(engineNode); engineNode = null;
    stopLoop(windNode); windNode = null;
    stopLoop(cabinNode); cabinNode = null;
    engineKind = null;
    loopsKey = null;
    if (ctx && ctx.state === 'running') ctx.suspend();
  }

  return {
    update, touchdown, click, set, start, dispose, engineStart, engineStop, setSpatial,
    get loaded() { return loadState; }, get files() { return Object.keys(buffers); },
  };
}
