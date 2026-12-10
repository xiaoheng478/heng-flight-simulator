// HENG FLIGHT SIMULATOR — 飞行阶段状态机（第二阶段）
// =====================================================================
// 目的：把「地面/空中 + 速度 + 升降率 + 相对跑道位置」合成一个明确的飞行阶段，
// 供 HUD、报告和评分使用，而不是让玩家自己猜现在该干什么。
// 判定只依赖飞行状态本身（不读输入），因此可以离线单测（tests/phase.test.mjs）。

export const PHASE_LABELS = {
  parked: '停机',
  taxi: '滑行',
  takeoff: '起飞滑跑',
  liftoff: '离地爬升',
  climb: '爬升',
  cruise: '巡航',
  descent: '下降',
  approach: '进近',
  flare: '拉平',
  touchdown: '接地',
  rollout: '着陆滑跑',
  stopped: '已停稳',
  crash: '坠毁',
};

const TAXI_KT = 25;          // 地面超过此速度、且还没离过地 → 起飞滑跑
const CLIMB_MIN_FPM = 120;   // 升降率门限：大于此值算爬升
const CRUISE_AGL_M = 200;    // 巡航判定需要的离地高度下限（低空平飞算进近/低空巡航）

/**
 * 计算下一个飞行阶段。
 * @param {object} o { onGround, gsKt, vsFpm, altAglM, wasAirborne, phase }
 */
export function nextPhase(o) {
  const { onGround, gsKt = 0, vsFpm = 0, altAglM = 0, wasAirborne = false, phase = 'parked', climbedAboveM = 0 } = o;
  if (o.crashed) return 'crash';
  if (onGround) {
    if (wasAirborne) {
      if (gsKt > 3) return 'rollout';
      return 'stopped';
    }
    if (gsKt > TAXI_KT) return 'takeoff';
    if (gsKt > 0.6) return 'taxi';
    return 'parked';
  }
  // 空中：先判拉平（离地 <60 m 且明显下降），再判进近，最后才是爬升/巡航/下降
  // 下降段用「迟滞」判定：一旦进入进近/拉平，只要还在低空、没明显复飞爬升，就保持住，
  // 否则升降率在门限附近抖动会让阶段标签来回闪（实机也不会「进近-巡航」反复横跳）
  // 只有「曾经爬升到 60 m 以上」才可能出现进近/拉平（防止刚离地时误判）
  const canApproach = climbedAboveM >= 60;
  const descending = vsFpm <= -60 && canApproach;
  if (phase === 'flare' && altAglM < 40 && vsFpm < 400 && canApproach) return 'flare';
  if (phase === 'approach' && altAglM < 300 && vsFpm < 400 && canApproach) {
    return (altAglM < 15 && vsFpm <= -40) ? 'flare' : 'approach';
  }
  if (descending && altAglM < 15) return 'flare';        // 最后十几米才算拉平
  if (descending && altAglM < 300) return 'approach';
  // 只有「刚离地、还在爬」才算离地爬升；一旦离过地，低空平飞/下降不再倒回这个阶段
  // 离地后 60 m 以下统一算「离地爬升」（含贴地平飞、轻微掉高），不会跳成“巡航”
  if (altAglM < 60 && wasAirborne && !canApproach) return 'liftoff';   // 离地后 60 m 内一律算离地爬升（不随升降率抖动）
  if (vsFpm <= -120) return 'descent';
  // 爬升/巡航之间也加迟滞，避免慢速爬升时升降率在门限附近抖动导致标签来回闪
  if (vsFpm >= CLIMB_MIN_FPM) return 'climb';
  if (phase === 'climb' && vsFpm >= CLIMB_MIN_FPM * 0.35) return 'climb';
  return 'cruise';
}

// 每个物理子步调用：维护当前阶段、阶段计时与滑跑距离
export function updatePhase(st, dt, d) {
  if (!st.stats.phaseTimes) st.stats.phaseTimes = {};
  // 记录本次飞行到过的最高离地高度：刚离地时高度还很低，不能把它当成「进近/拉平」
  // V3.0：用真实 AGL（地形之上），不再用相对机场标高面的 pos.y
  st.phaseMaxAlt = Math.max(st.phaseMaxAlt || 0, st.agl != null ? st.agl : st.pos.y);
  if (!st.stats.phaseLog) st.stats.phaseLog = [];
  // 接地瞬间保留 2 秒 "touchdown" 阶段，给玩家/报告一个明确的「刚接地」提示
  if (st._tdHold > 0) {
    st._tdHold -= dt;
    st.phase = 'touchdown';
    st.stats.phaseTimes.touchdown = (st.stats.phaseTimes.touchdown || 0) + dt;
    // 这 2 秒也要进阶段时间线，否则报告里接地这一环是缺的（r22 修复 M8）；
    // 只在末条不是 touchdown 时补一条，避免每帧重复写
    const lastTd = st.stats.phaseLog[st.stats.phaseLog.length - 1];
    if (!lastTd || lastTd.phase !== 'touchdown') {
      st.stats.phaseLog.push({ t: st.stats.totalTime, phase: 'touchdown', label: PHASE_LABELS.touchdown });
    }
    return st.phase;
  }
  const altAgl = st.agl != null ? st.agl : st.pos.y;
  const next = nextPhase({
    onGround: st.onGround, gsKt: d.gsKt, vsFpm: d.vsFpm, altAglM: altAgl,
    wasAirborne: st.stats.wasAirborne, phase: st.phase, crashed: st.crashed,
    climbedAboveM: st.phaseMaxAlt || 0,
  });
  if (next !== st.phase) {
    // 记录阶段切换（报告里的时间线用），相邻重复阶段不重复记
    const prev = st.phase;
    const last = st.stats.phaseLog[st.stats.phaseLog.length - 1];
    if (!last || last.phase !== next) {
      st.stats.phaseLog.push({ t: st.stats.totalTime, phase: next, label: PHASE_LABELS[next] || next });
    }
    if (prev) st._phasePrev = prev;
    st.phase = next;
    st.phaseTime = 0;
  } else {
    st.phaseTime = (st.phaseTime || 0) + dt;
    st.stats.phaseTimes[st.phase] = (st.stats.phaseTimes[st.phase] || 0) + dt;
  }
  // 起飞滑跑 / 着陆滑跑的实测距离（跑道局部系：-z 为前进方向）
  // 起飞滑跑距离口径：松刹车起滑到离地。旧逻辑地速一过 1 kt 就累计，找跑道、
  // 等待的滑行段会被整段算进去（r22 修复 H3）；现在先等「起飞滑跑真正开始」
  // 置位 rollStarted（驻车刹车已松开 + 发动机输出达到起飞量级 + 在地面未离地），
  // 置位后才开始累计——小油门滑行不置位、不计入。
  if (st.onGround && !st.stats.wasAirborne) {
    if (!st.stats.rollStarted && !st.parkBrake && st._eo && st._eo.out01 >= 0.75) {
      st.stats.rollStarted = true;
    }
    if (st.stats.rollStarted) {
      st.stats.takeoffRollDistanceM = (st.stats.takeoffRollDistanceM || 0) + Math.max(0, d.gsKt) * 0.514444 * dt;
    }
  }
  if (st.phase === 'rollout' || st.phase === 'touchdown') {
    st.stats.landingRollDistanceM = (st.stats.landingRollDistanceM || 0) + Math.max(0, d.gsKt) * 0.514444 * dt;
  }
  if (st.phase === 'climb' || st.phase === 'liftoff') {
    if (d.vsFpm > (st.stats.maxClimbFpm || 0)) st.stats.maxClimbFpm = d.vsFpm;
  }
  return st.phase;
}
