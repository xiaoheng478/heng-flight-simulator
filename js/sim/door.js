// HENG FLIGHT SIMULATOR — 客舱门状态机（V5.1）
// =====================================================================
// 为什么要独立状态机：旧版没有任何舱门状态，玩家选完飞机看到的就是
// "舱门一直开着"（实际是起的落架舱门贴片太大，看着像货舱门开着）。
// 现在客舱门有自己的 CLOSED / OPENING / OPEN / CLOSING 四态：
//   · 出生即 CLOSED（选飞机不会自动开门）
//   · 只有在地面（WOW）才能开；空中只允许关，不许开
//   · 开门/关门有 3.2 s 过渡，不允许瞬间切换
//   · 发动机在转且已推出滑行时开门给警告（不阻止，但提示风险）
// =====================================================================

export const DOOR_STATE = {
  CLOSED: 'closed', OPENING: 'opening', OPEN: 'open', CLOSING: 'closing',
};

const OPEN_SEC = 3.2;   // 全程开/关时间（秒）

export function createDoor() {
  return {
    pos: 0,          // 0 = 全关，1 = 全开
    target: 0,
    state: DOOR_STATE.CLOSED,
  };
}

/** 请求开门/关门；返回 { ok, msg } 供 UI 提示 */
export function requestDoor(door, wantOpen, st) {
  if (!door) return { ok: false, msg: '' };
  const airborne = st && !st.onGround;
  if (wantOpen && airborne) {
    return { ok: false, msg: '⚠ 空中禁止打开客舱门（客舱已增压）' };
  }
  // 驻车刹车判定用 !st.parkBrake：写成 === false 时，parkBrake 为 undefined
  // （旧存档/异常状态）会整段跳过移动检查（r22 修复 M5）
  if (wantOpen && st && !st.parkBrake && st.derived && st.derived.gsKt > 3) {
    return { ok: false, msg: '⚠ 飞机在移动，先停稳再开门' };
  }
  door.target = wantOpen ? 1 : 0;
  if (wantOpen) door.state = DOOR_STATE.OPENING;
  else door.state = DOOR_STATE.CLOSING;
  if (wantOpen && st && st.derived && st.derived.engineRunning) {
    // 文件头承诺的「发动机在转时开门给警告」：不阻止开门，只提示风险（r22 补齐 M5）
    return { ok: true, msg: '⚠ 发动机运转中，客舱门开启——请远离进气口与排气区' };
  }
  return { ok: true, msg: wantOpen ? '客舱门开启中…' : '客舱门关闭中…' };
}

/** 每个物理步推进 */
export function stepDoor(door, st, dt) {
  if (!door) return;
  const step = dt / OPEN_SEC;
  if (door.pos < door.target) door.pos = Math.min(door.target, door.pos + step);
  else if (door.pos > door.target) door.pos = Math.max(door.target, door.pos - step);
  if (door.pos >= 1 - 1e-6) door.state = DOOR_STATE.OPEN;
  else if (door.pos <= 1e-6) door.state = DOOR_STATE.CLOSED;
  else door.state = door.target > 0.5 ? DOOR_STATE.OPENING : DOOR_STATE.CLOSING;
  // 空中被强制（例如阶段跳转把飞机送上天）：门必须能关上，不阻止
  if (st && !st.onGround && door.target > 0.5) { door.target = 0; door.state = DOOR_STATE.CLOSING; }
}

export function doorLabel(door) {
  if (!door) return '关闭';
  switch (door.state) {
    case DOOR_STATE.OPEN: return '已开';
    case DOOR_STATE.OPENING: return `${Math.round(door.pos * 100)}% 开`;
    case DOOR_STATE.CLOSING: return `${Math.round((1 - door.pos) * 100)}% 关`;
    default: return '关闭';
  }
}
