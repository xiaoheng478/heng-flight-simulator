// HENG FLIGHT SIMULATOR — 控制输入（键盘 + 触控）
// 键盘：W/S 俯仰（S 拉杆抬头），A/D 横滚，Q/E 方向舵，Shift/Ctrl 油门，
//       G 起落架，F 襟翼循环，B 刹车，V 视角，P/Esc 暂停，Enter 发动机启动/停车。
// 触控：左侧虚拟摇杆（俯仰+横滚，松手回中），方向舵左右键（按住），
//       右侧油门滑块（保持位置），襟翼/起落架/刹车/视角按钮。
// 灵敏度设置真实缩放摇杆与按键的输入速率/幅度。

export class InputController {
  constructor({ sensitivity = 1, onAction = () => {} } = {}) {
    this.ctl = { throttle: 0, elevator: 0, aileron: 0, rudder: 0, brake: false };
    this.keys = {};
    this.sensitivity = sensitivity;
    this.onAction = onAction;
    this.stick = { x: 0, y: 0, active: false };
    this.rudderTouch = 0;
    this.brakeTouch = false;
    this.enabled = false;
    this._kb = (e) => this.keyEvent(e);
  }
  attach() {
    window.addEventListener('keydown', this._kb);
    window.addEventListener('keyup', this._kb);
    this.enabled = true;
  }
  detach() {
    window.removeEventListener('keydown', this._kb);
    window.removeEventListener('keyup', this._kb);
    this.enabled = false;
    this.keys = {};
  }
  keyEvent(e) {
    const down = e.type === 'keydown';
    const k = e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(k)) e.preventDefault();
    if (down && !e.repeat) {
      if (k === 'g' || k === 'G') this.onAction('gear');
      if (k === 'f' || k === 'F') this.onAction('flap');
      if (k === 'v' || k === 'V') this.onAction('camera');
      if (k === 'p' || k === 'P' || k === 'Escape') this.onAction('pause');
      if (k === 'Enter') this.onAction('engine');
    }
    this.keys[k.length === 1 ? k.toLowerCase() : k] = down;
  }
  // 每帧调用：由按键/触控合成控制量
  update(dt) {
    const c = this.ctl, k = this.keys, s = this.sensitivity;
    // 键盘目标值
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
    // 触控摇杆优先
    if (this.stick.active) { eT = this.stick.y; aT = this.stick.x; }
    if (this.rudderTouch !== 0) rT = this.rudderTouch;
    // 平滑趋近（速率受灵敏度影响）
    const rate = 3.2 * s;
    const chase = (cur, tgt) => {
      const d = tgt * s - cur;
      const step = rate * dt;
      return cur + Math.max(-step, Math.min(step, d));
    };
    c.elevator = chase(c.elevator, Math.max(-1, Math.min(1, eT)));
    c.aileron = chase(c.aileron, Math.max(-1, Math.min(1, aT)));
    c.rudder = chase(c.rudder, Math.max(-1, Math.min(1, rT)));
    return c;
  }
  setThrottle(v) { this.ctl.throttle = Math.max(0, Math.min(1, v)); }
}

// 在元素上绑定虚拟摇杆：返回解绑函数
export function bindStick(el, knob, input) {
  let pid = null;
  const setFromEvent = (e) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    input.stick.x = dx;           // 右压杆
    input.stick.y = dy;           // 向下拉 = 拉杆抬头（与屏幕直觉一致）
    input.stick.active = true;
    knob.style.transform = `translate(${dx * r.width * 0.3}px, ${dy * r.height * 0.3}px)`;
  };
  const end = () => {
    pid = null;
    input.stick.x = 0; input.stick.y = 0; input.stick.active = false;
    knob.style.transform = 'translate(0px, 0px)';
  };
  el.addEventListener('pointerdown', (e) => { pid = e.pointerId; el.setPointerCapture(pid); setFromEvent(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === pid) setFromEvent(e); });
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  return () => {};
}

// 油门滑块：垂直拖动，松手保持
export function bindThrottle(el, fill, input, onChange) {
  let pid = null;
  const setFromEvent = (e) => {
    const r = el.getBoundingClientRect();
    const frac = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    input.setThrottle(frac);
    fill.style.height = (frac * 100) + '%';
    if (onChange) onChange(frac);
  };
  el.addEventListener('pointerdown', (e) => { pid = e.pointerId; el.setPointerCapture(pid); setFromEvent(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === pid) setFromEvent(e); });
  el.addEventListener('pointerup', () => { pid = null; });
  el.addEventListener('pointercancel', () => { pid = null; });
  return (frac) => { fill.style.height = (frac * 100) + '%'; };
}

// 按住型按钮（刹车/方向舵）
export function bindHold(el, on, off) {
  const start = (e) => { e.preventDefault(); on(); el.classList.add('active'); };
  const end = () => { off(); el.classList.remove('active'); };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointerleave', end);
  el.addEventListener('pointercancel', end);
}
