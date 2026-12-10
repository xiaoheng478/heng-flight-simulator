// HENG FLIGHT SIMULATOR — 控制输入 v2（键盘 + 多点触控）
// =====================================================================
// V2 修复要点（对应任务书 21.2/21.3）：
// 1. 每个控件只接受自己的 pointerId，抬手/取消都校验 id，别的指头抬不起作用。
// 2. pointerup / pointercancel / lostpointercapture 三路兜底 + window 级兜底，
//    Android 手势接管、系统弹窗抢走触点也不会留下残留输入。
// 3. 窗口失焦、切后台（visibilitychange）、屏幕旋转（orientationchange/resize）
//    一律清空所有输入并让飞机回到中立操纵。
// 4. 摇杆/方向舵实现死区（deadzone），手指轻微抖动不再产生非零舵量。
// 5. attach() 幂等，重复调用不会重复注册监听（避免旧版可能出现的重复事件）。
// 6. 松手后输入以固定速率回零，不允许“松手还在慢慢转”。
// 控制约定不变：elevator +1 拉杆抬头，aileron +1 右压杆，rudder +1 右舵。
// =====================================================================

const clamp11 = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);

function deadzone(v, dz) {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  const out = (a - dz) / (1 - dz);        // 死区外重新归一化，压杆到底仍是 1
  return v < 0 ? -out : out;
}

export class InputController {
  constructor({ sensitivity = 1, onAction = () => {}, deadzone: dz = 0.08 } = {}) {
    this.ctl = { throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false };
    this.keys = {};
    this.sensitivity = sensitivity;
    this.onAction = onAction;
    this.stick = { x: 0, y: 0, active: false, pointerId: null, raw: { x: 0, y: 0 } };
    this.rudderTouch = 0;
    this.brakeTouch = false;
    this.deadzone = dz;             // 摇杆死区
    this.rudderDeadzone = 0.12;     // 方向舵点击按钮为离散值，死区只作用于模拟量
    this.enabled = false;
    this._kb = (e) => this.keyEvent(e);
    this._attached = false;
    this._lastReason = '';
  }

  attach() {
    if (this._attached) return;
    this._attached = true;
    window.addEventListener('keydown', this._kb);
    window.addEventListener('keyup', this._kb);
    this.enabled = true;
  }

  detach() {
    if (this._attached) {
      window.removeEventListener('keydown', this._kb);
      window.removeEventListener('keyup', this._kb);
    }
    this._attached = false;
    this.enabled = false;
    this.keys = {};
    this.resetAll('detach');
  }

  /**
   * 把所有操纵输入清零（不含油门，油门是有意保持的）。
   * 用于：失焦、切后台、旋转屏幕、暂停、切换飞行。
   */
  resetAll(reason = '') {
    this.stick.x = 0; this.stick.y = 0; this.stick.active = false;
    this.stick.pointerId = null; this.stick.raw = { x: 0, y: 0 };
    this.rudderTouch = 0;
    this.brakeTouch = false;
    // 按键状态必须一并清掉：失焦/切后台时 keyup 会被系统吞掉，若 keys 里
    // 还留着 's'/'w' 等键，恢复后 update() 会继续按住舵面（r22 修复 H2）
    this.keys = {};
    this.ctl.elevator = 0; this.ctl.aileron = 0; this.ctl.rudder = 0;
    this._lastReason = reason;
  }

  /** 只清除摇杆（用于 pointer 丢失时，避免误伤方向舵/刹车） */
  resetStick(reason = '') {
    this.stick.x = 0; this.stick.y = 0; this.stick.active = false;
    this.stick.pointerId = null; this.stick.raw = { x: 0, y: 0 };
    this._lastReason = reason;
  }

  keyEvent(e) {
    const t = e.target;
    // 在输入框/滑块里打字时不吃按键
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    const down = e.type === 'keydown';
    const k = e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(k)) e.preventDefault();
    if (down && !e.repeat) {
      if (k === 'g' || k === 'G') this.onAction('gear');
      if (k === 'f' || k === 'F') this.onAction('flap');
      if (k === 'v' || k === 'V') this.onAction('camera');
      if (k === 'p' || k === 'P' || k === 'Escape') this.onAction('pause');
      if (k === 'Enter') this.onAction('engine');
      if (k === 'F3') { e.preventDefault(); this.onAction('debug'); }
    }
    this.keys[k.length === 1 ? k.toLowerCase() : k] = down;
  }

  // 每帧调用：由按键/触控合成控制量
  update(dt) {
    dt = Number.isFinite(dt) ? Math.min(0.05, Math.max(0.001, dt)) : 0.016;
    const c = this.ctl, k = this.keys, s = this.sensitivity;
    let eT = 0, aT = 0, rT = 0;
    if (k['s'] || k['ArrowDown']) eT += 1;        // 拉杆抬头
    if (k['w'] || k['ArrowUp']) eT -= 1;          // 推杆低头
    if (k['a'] || k['ArrowLeft']) aT -= 1;
    if (k['d'] || k['ArrowRight']) aT += 1;
    if (k['q']) rT -= 1;
    if (k['e']) rT += 1;
    if (k['Shift']) c.throttle = Math.min(1, c.throttle + dt * 0.55);
    if (k['Control']) c.throttle = Math.max(0, c.throttle - dt * 0.55);
    c.brake = !!(k['b'] || this.brakeTouch);
    // 触控摇杆优先（死区过滤后的值）
    if (this.stick.active) {
      eT = deadzone(clamp11(this.stick.y), this.deadzone);
      aT = deadzone(clamp11(this.stick.x), this.deadzone);
    }
    const rud = this.rudderTouch;
    if (rud !== 0) rT = Math.sign(rud) * Math.min(1, Math.abs(rud));
    // 平滑趋近：压杆快、回中更快（松手立即开始回零，不留残余舵量）
    const pressRate = 3.2 * s;
    const releaseRate = 6.0;                    // 单位/秒，约 0.17 s 回中
    const chase = (cur, tgt) => {
      const d = tgt * s - cur;
      const rate = (tgt === 0 || Math.abs(d) < Math.abs(cur)) ? releaseRate : pressRate;
      const step = rate * dt;
      return cur + Math.max(-step, Math.min(step, d));
    };
    c.elevator = chase(c.elevator, clamp11(eT));
    c.aileron = chase(c.aileron, clamp11(aT));
    c.rudder = chase(c.rudder, clamp11(rT));
    // 数值保护：任何异常值都不允许突破 [-1,1]
    c.elevator = clamp11(c.elevator);
    c.aileron = clamp11(c.aileron);
    c.rudder = clamp11(c.rudder);
    if (!Number.isFinite(c.throttle)) c.throttle = 0;
    return c;
  }

  setThrottle(v) { this.ctl.throttle = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0)); }
}

// ---------------------------------------------------------------------------
// 虚拟摇杆：只接受属于自己的 pointerId，松手/取消/丢捕获三路复位
// ---------------------------------------------------------------------------
export function bindStick(el, knob, input, opts = {}) {
  let pid = null;
  const knobR = () => { try { return el.getBoundingClientRect(); } catch { return null; } };

  const apply = (e) => {
    const r = knobR();
    if (!r || r.width < 8 || r.height < 8) return;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2);
    let dy = (e.clientY - cy) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    input.stick.raw = { x: dx, y: dy };
    input.stick.x = dx;
    input.stick.y = dy;
    input.stick.active = true;
    input.stick.pointerId = pid;
    if (knob) knob.style.transform = `translate(${dx * r.width * 0.3}px, ${dy * r.height * 0.3}px)`;
  };

  const release = (why) => {
    pid = null;
    input.resetStick('stick:' + why);
    if (knob) knob.style.transform = 'translate(0px, 0px)';
  };

  const down = (e) => {
    if (pid !== null) return;                  // 已有一指控制，忽略第二指
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pid = e.pointerId;
    try { el.setPointerCapture(pid); } catch { /* 部分浏览器不支持，靠 window 兜底 */ }
    apply(e);
    e.preventDefault();
  };
  const move = (e) => { if (pid !== null && e.pointerId === pid) { apply(e); e.preventDefault(); } };
  const up = (e) => { if (pid !== null && e.pointerId === pid) release('up'); };
  const cancel = (e) => { if (pid !== null && e.pointerId === pid) release('cancel'); };

  el.addEventListener('pointerdown', down, { passive: false });
  el.addEventListener('pointermove', move, { passive: false });
  // 捕获丢失（系统手势/来电）也会复位
  el.addEventListener('lostpointercapture', (e) => { if (pid !== null && e.pointerId === pid) release('lostcap'); });
  // window 级兜底：即使 up 落在元素外也能收到
  const wUp = (e) => { if (pid !== null && e.pointerId === pid) release('winup'); };
  window.addEventListener('pointerup', wUp, true);
  window.addEventListener('pointercancel', wUp, true);

  const unbind = () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', wUp, true);
    window.removeEventListener('pointercancel', wUp, true);
    release('unbind');
  };
  input._stickUnbind = unbind;
  input._stickKnob = knob;
  return unbind;
}

// ---------------------------------------------------------------------------
// 油门滑块：垂直拖动，松手保持
// ---------------------------------------------------------------------------
export function bindThrottle(el, fill, input, onChange) {
  let pid = null;
  const apply = (e) => {
    const r = el.getBoundingClientRect();
    if (!r.height) return;
    const frac = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    input.setThrottle(frac);
    if (fill) fill.style.height = (frac * 100) + '%';
    if (onChange) onChange(frac);
  };
  const down = (e) => {
    if (pid !== null) return;
    pid = e.pointerId;
    try { el.setPointerCapture(pid); } catch { /* ignore */ }
    apply(e); e.preventDefault();
  };
  const move = (e) => { if (pid !== null && e.pointerId === pid) { apply(e); e.preventDefault(); } };
  const up = (e) => { if (pid !== null && e.pointerId === pid) pid = null; };
  el.addEventListener('pointerdown', down, { passive: false });
  el.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return (frac) => {
    if (fill) fill.style.height = (Math.max(0, Math.min(1, frac)) * 100) + '%';
  };
}

// ---------------------------------------------------------------------------
// 按住型按钮（方向舵 / 刹车类瞬时操作）
// 关键：记录自己的 pointerId，pointerleave 不再结束（手指滑出按钮时保持按住），
// 只有 pointerup / pointercancel / 失焦 才结束——避免“松手后方向舵还压着”。
// ---------------------------------------------------------------------------
export function bindHold(el, on, off, opts = {}) {
  let pid = null;
  const start = (e) => {
    if (pid !== null) return;
    pid = e.pointerId;
    try { el.setPointerCapture(pid); } catch { /* ignore */ }
    on(); el.classList.add('active');
    e.preventDefault();
  };
  const end = (e) => {
    if (pid === null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== pid) return;
    pid = null;
    off(); el.classList.remove('active');
  };
  el.addEventListener('pointerdown', start, { passive: false });
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  const wEnd = (e) => { if (pid !== null && e.pointerId === pid) end(e); };
  window.addEventListener('pointerup', wEnd, true);
  window.addEventListener('pointercancel', wEnd, true);
  const blurEnd = () => { if (pid !== null) { pid = null; off(); el.classList.remove('active'); } };
  window.addEventListener('blur', blurEnd);
  const unbind = () => {
    el.removeEventListener('pointerdown', start);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    window.removeEventListener('pointerup', wEnd, true);
    window.removeEventListener('pointercancel', wEnd, true);
    window.removeEventListener('blur', blurEnd);
    if (pid !== null) { pid = null; off(); el.classList.remove('active'); }
  };
  return unbind;
}

// ---------------------------------------------------------------------------
// 全局输入安全网：失焦 / 切后台 / 旋转 / 页面隐藏 一律清空操纵输入
// ---------------------------------------------------------------------------
export function installInputSafety(input, { onPause } = {}) {
  const clear = (why) => {
    input.resetAll(why);
    if (input._stickKnob) input._stickKnob.style.transform = 'translate(0px,0px)';
    if (typeof onPause === 'function') onPause(why);
  };
  const onHide = () => { if (document.hidden) clear('visibility'); };
  const onBlur = () => clear('blur');
  const onRotate = () => clear('rotate');
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('orientationchange', onRotate);
  window.addEventListener('pagehide', onHide);
  // resize 只在宽高比翻转（旋转）时清，避免键盘弹出误清
  let w = window.innerWidth, h = window.innerHeight;
  window.addEventListener('resize', () => {
    const rotated = (window.innerWidth > window.innerHeight) !== (w > h);
    w = window.innerWidth; h = window.innerHeight;
    if (rotated) clear('resize-rotate');
  });
  return () => {
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('orientationchange', onRotate);
    window.removeEventListener('pagehide', onHide);
  };
}
