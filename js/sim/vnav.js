// HENG FLIGHT SIMULATOR — VNAV 垂直导航下降剖面计算（V5.3）
// =====================================================================
// 来源：GPT 生成的 VNAV 模块（vnav.js v1.0.0，CommonJS），经豆包云电脑与
// 本地 Node 双重运行验证（基准场景 TOD=106.77 NM、所需下降率 2388 fpm），
// 本文件按项目 ESM 风格移植，计算逻辑与原模块一致。
// 功能：计算下降顶点 TOD、标准 3° 下降剖面、按地速 GS 换算所需垂直速度、
// 检查最大下降率限制与航路点高度限制，输出结构化结果。
// 单位：altitude ft / distance NM / speed kt / vertical speed fpm。
// =====================================================================

export const VNAV_CONSTANTS = Object.freeze({
  FEET_PER_NM: 6076.12,
  DEFAULT_DESCENT_ANGLE_DEG: 3.0,
  DEFAULT_TARGET_ALTITUDE_FT: 3000,
  DEFAULT_MAX_DESCENT_RATE_FPM: 3000,
  MIN_GROUNDSPEED_KT: 30,
  MIN_DESCENT_ANGLE_DEG: 0.5,
  MAX_DESCENT_ANGLE_DEG: 6.0,
  EPSILON: 0.001
});

/**
 * 输入参数验证
 */
function validateInput(input) {
  if (!input || typeof input !== 'object') {
    throw new TypeError('VNAV 输入必须是对象');
  }

  const required = [
    'cruiseAltitudeFt',
    'targetAltitudeFt',
    'distanceToDestinationNm',
    'groundSpeedKt'
  ];

  for (const key of required) {
    if (!Number.isFinite(input[key])) {
      throw new TypeError(`缺少有效参数: ${key}`);
    }
  }

  if (input.cruiseAltitudeFt <= input.targetAltitudeFt) {
    throw new RangeError('巡航高度必须高于目标进近高度');
  }

  if (input.distanceToDestinationNm < 0) {
    throw new RangeError('目的地距离不能小于 0');
  }

  if (input.groundSpeedKt < VNAV_CONSTANTS.MIN_GROUNDSPEED_KT) {
    throw new RangeError('地速过低，无法进行可靠的 VNAV 计算');
  }

  const angle = input.descentAngleDeg ??
    VNAV_CONSTANTS.DEFAULT_DESCENT_ANGLE_DEG;

  if (
    angle < VNAV_CONSTANTS.MIN_DESCENT_ANGLE_DEG ||
    angle > VNAV_CONSTANTS.MAX_DESCENT_ANGLE_DEG
  ) {
    throw new RangeError('下降角必须在 0.5° 至 6° 之间');
  }

  const maxRate = input.maxDescentRateFpm ??
    VNAV_CONSTANTS.DEFAULT_MAX_DESCENT_RATE_FPM;

  if (!Number.isFinite(maxRate) || maxRate <= 0) {
    throw new RangeError('最大下降率必须大于 0');
  }

  if (
    input.minDescentRateFpm !== undefined &&
    (
      !Number.isFinite(input.minDescentRateFpm) ||
      input.minDescentRateFpm < 0 ||
      input.minDescentRateFpm > maxRate
    )
  ) {
    throw new RangeError('最小下降率参数无效');
  }

  return {
    angle,
    maxRate
  };
}

/**
 * 根据下降角计算每海里下降高度。
 *
 * 公式：
 * 高度梯度 = 6076.12 × tan(下降角)
 *
 * 3° 时约为 318 ft/NM。
 */
export function calculateAltitudeGradient(angleDeg) {
  const angleRad = angleDeg * Math.PI / 180;

  return VNAV_CONSTANTS.FEET_PER_NM *
    Math.tan(angleRad);
}

/**
 * 计算 TOD。
 *
 * 公式：
 * TOD距离 = 高度差 / 每海里下降高度
 *
 * TOD 表示距离目的地还有多少海里时开始下降。
 */
export function calculateTOD(
  cruiseAltitudeFt,
  targetAltitudeFt,
  altitudeGradientFtPerNm
) {
  const altitudeDifferenceFt =
    cruiseAltitudeFt - targetAltitudeFt;

  return {
    altitudeDifferenceFt,
    todDistanceBeforeDestinationNm:
      altitudeDifferenceFt / altitudeGradientFtPerNm
  };
}

/**
 * 计算 3° 下降所需垂直速度。
 *
 * 公式：
 * 垂直速度 = GS × 6076.12 / 60 × tan(下降角)
 *
 * 注意：
 * 这里使用的是地速 GS。
 * 输入 GS 已包含风对地速的影响，不再重复叠加风速。
 */
export function calculateRequiredDescentRate(
  groundSpeedKt,
  angleDeg
) {
  const angleRad = angleDeg * Math.PI / 180;

  return (
    groundSpeedKt *
    VNAV_CONSTANTS.FEET_PER_NM /
    60 *
    Math.tan(angleRad)
  );
}

/**
 * 计算指定航路点的理论下降剖面高度。
 *
 * waypointDistanceToDestinationNm：
 * 航路点距离目的地的剩余距离。
 *
 * 航路点位于 TOD 之前：
 * 保持巡航高度。
 *
 * 航路点位于 TOD 之后：
 * 按标准下降梯度计算高度。
 */
export function calculateProfileAltitude({
  cruiseAltitudeFt,
  targetAltitudeFt,
  waypointDistanceToDestinationNm,
  todDistanceBeforeDestinationNm,
  altitudeGradientFtPerNm
}) {
  const descentDistanceNm = Math.max(
    0,
    todDistanceBeforeDestinationNm -
    waypointDistanceToDestinationNm
  );

  const predictedAltitudeFt = Math.max(
    targetAltitudeFt,
    cruiseAltitudeFt -
    descentDistanceNm * altitudeGradientFtPerNm
  );

  return {
    predictedAltitudeFt,
    descentDistanceNm
  };
}

/**
 * 读取航路点高度约束。
 *
 * 支持：
 *
 * { minAltitudeFt: 10000 }
 * { maxAltitudeFt: 12000 }
 * { minAltitudeFt: 10000, maxAltitudeFt: 12000 }
 * { atOrAboveFt: 10000 }
 * { atOrBelowFt: 12000 }
 * { altitudeFt: 11000, type: 'at' }
 */
function normalizeConstraint(waypoint) {
  const constraint = waypoint.altitudeConstraint || waypoint;

  let minAltitudeFt = constraint.minAltitudeFt;
  let maxAltitudeFt = constraint.maxAltitudeFt;

  if (constraint.atOrAboveFt !== undefined) {
    minAltitudeFt = constraint.atOrAboveFt;
  }

  if (constraint.atOrBelowFt !== undefined) {
    maxAltitudeFt = constraint.atOrBelowFt;
  }

  if (constraint.type === 'at') {
    minAltitudeFt = constraint.altitudeFt;
    maxAltitudeFt = constraint.altitudeFt;
  }

  if (
    minAltitudeFt !== undefined &&
    !Number.isFinite(minAltitudeFt)
  ) {
    throw new TypeError('航路点最低高度限制无效');
  }

  if (
    maxAltitudeFt !== undefined &&
    !Number.isFinite(maxAltitudeFt)
  ) {
    throw new TypeError('航路点最高高度限制无效');
  }

  if (
    minAltitudeFt !== undefined &&
    maxAltitudeFt !== undefined &&
    minAltitudeFt > maxAltitudeFt
  ) {
    throw new RangeError('航路点最低高度不能高于最高高度');
  }

  return {
    minAltitudeFt,
    maxAltitudeFt
  };
}

/**
 * 检查航路点高度约束。
 *
 * 注意：
 * 这里检查的是标准 3° 下降剖面下的预测高度。
 * 不会擅自修改 TOD 或飞机的目标高度。
 */
export function checkWaypointConstraints(input, profile) {
  const waypoints = input.waypoints || [];

  if (!Array.isArray(waypoints)) {
    throw new TypeError('waypoints 必须是数组');
  }

  const results = waypoints.map((waypoint, index) => {
    if (!waypoint || typeof waypoint !== 'object') {
      throw new TypeError(`第 ${index + 1} 个航路点无效`);
    }

    if (!Number.isFinite(waypoint.distanceToDestinationNm)) {
      throw new TypeError(
        `航路点 ${waypoint.name || index + 1} 缺少有效距离`
      );
    }

    if (
      waypoint.distanceToDestinationNm < 0 ||
      waypoint.distanceToDestinationNm >
        input.distanceToDestinationNm
    ) {
      throw new RangeError(
        `航路点 ${waypoint.name || index + 1} 的距离超出航线范围`
      );
    }

    const constraint = normalizeConstraint(waypoint);

    const altitude = calculateProfileAltitude({
      cruiseAltitudeFt: input.cruiseAltitudeFt,
      targetAltitudeFt: input.targetAltitudeFt,
      waypointDistanceToDestinationNm:
        waypoint.distanceToDestinationNm,
      todDistanceBeforeDestinationNm:
        profile.todDistanceBeforeDestinationNm,
      altitudeGradientFtPerNm:
        profile.altitudeGradientFtPerNm
    });

    const predicted = altitude.predictedAltitudeFt;

    const aboveMinimum =
      constraint.minAltitudeFt === undefined ||
      predicted + VNAV_CONSTANTS.EPSILON >=
        constraint.minAltitudeFt;

    const belowMaximum =
      constraint.maxAltitudeFt === undefined ||
      predicted - VNAV_CONSTANTS.EPSILON <=
        constraint.maxAltitudeFt;

    const passed = aboveMinimum && belowMaximum;

    let status = 'UNRESTRICTED';

    if (constraint.minAltitudeFt !== undefined ||
      constraint.maxAltitudeFt !== undefined) {
      status = passed ? 'PASS' : 'FAIL';
    }

    return {
      name: waypoint.name || `WP${index + 1}`,
      distanceToDestinationNm:
        waypoint.distanceToDestinationNm,
      predictedAltitudeFt: Math.round(predicted),
      minAltitudeFt: constraint.minAltitudeFt ?? null,
      maxAltitudeFt: constraint.maxAltitudeFt ?? null,
      descentDistanceNm:
        Number(altitude.descentDistanceNm.toFixed(2)),
      status,
      passed
    };
  });

  return {
    total: results.length,
    checked: results.filter(
      item => item.status !== 'UNRESTRICTED'
    ).length,
    passed: results.filter(
      item => item.status === 'PASS'
    ).length,
    failed: results.filter(
      item => item.status === 'FAIL'
    ).length,
    allPassed: results.every(item => item.passed),
    results
  };
}

/**
 * VNAV 主计算接口。
 *
 * 输入示例：
 * {
 *   cruiseAltitudeFt: 37000,
 *   targetAltitudeFt: 3000,
 *   distanceToDestinationNm: 1500,
 *   groundSpeedKt: 450,
 *   maxDescentRateFpm: 3000,
 *   descentAngleDeg: 3,
 *   waypoints: []
 * }
 */
export function calculateVNAV(input) {
  const { angle, maxRate } = validateInput(input);

  const gradient = calculateAltitudeGradient(angle);

  const tod = calculateTOD(
    input.cruiseAltitudeFt,
    input.targetAltitudeFt,
    gradient
  );

  const requiredRate = calculateRequiredDescentRate(
    input.groundSpeedKt,
    angle
  );

  const distanceToTODFromCurrentNm =
    input.distanceToDestinationNm -
    tod.todDistanceBeforeDestinationNm;

  const minRate = input.minDescentRateFpm ?? 0;

  const descentRateWithinLimit =
    requiredRate <= maxRate + VNAV_CONSTANTS.EPSILON &&
    requiredRate >= minRate - VNAV_CONSTANTS.EPSILON;

  let flightPhase;

  if (distanceToTODFromCurrentNm > VNAV_CONSTANTS.EPSILON) {
    flightPhase = 'CRUISE';
  } else if (
    distanceToTODFromCurrentNm >= -VNAV_CONSTANTS.EPSILON
  ) {
    flightPhase = 'TOD';
  } else {
    flightPhase = 'DESCENT';
  }

  const warnings = [];

  if (!descentRateWithinLimit) {
    warnings.push({
      code: 'DESCENT_RATE_LIMIT',
      message: '标准下降剖面所需下降率超出配置的下降率限制'
    });
  }

  if (distanceToTODFromCurrentNm < 0) {
    warnings.push({
      code: 'TOD_PASSED',
      message: '飞机当前位置已经越过理论下降顶点'
    });
  }

  if (tod.todDistanceBeforeDestinationNm >
    input.distanceToDestinationNm) {
    warnings.push({
      code: 'INSUFFICIENT_DISTANCE',
      message: '当前剩余距离不足以在标准 3° 剖面内完成计划下降'
    });
  }

  const profile = {
    todDistanceBeforeDestinationNm:
      tod.todDistanceBeforeDestinationNm,
    altitudeGradientFtPerNm: gradient
  };

  const waypointChecks = checkWaypointConstraints(
    input,
    profile
  );

  if (waypointChecks.failed > 0) {
    warnings.push({
      code: 'WAYPOINT_CONSTRAINT_VIOLATION',
      message: `${waypointChecks.failed} 个航路点不满足高度限制`
    });
  }

  return {
    success: true,
    version: '1.0.0',
    mode: 'VNAV',

    inputs: {
      cruiseAltitudeFt: input.cruiseAltitudeFt,
      targetAltitudeFt: input.targetAltitudeFt,
      distanceToDestinationNm:
        input.distanceToDestinationNm,
      groundSpeedKt: input.groundSpeedKt,
      descentAngleDeg: angle,
      maxDescentRateFpm: maxRate,
      minDescentRateFpm: minRate
    },

    descentProfile: {
      altitudeDifferenceFt: tod.altitudeDifferenceFt,

      altitudeGradientFtPerNm:
        Number(gradient.toFixed(2)),

      todDistanceBeforeDestinationNm:
        Number(
          tod.todDistanceBeforeDestinationNm.toFixed(2)
        ),

      distanceToTODFromCurrentNm:
        Number(
          distanceToTODFromCurrentNm.toFixed(2)
        ),

      requiredDescentRateFpm:
        Math.round(requiredRate),

      commandedVerticalSpeedFpm:
        -Math.round(requiredRate),

      maxDescentRateFpm: maxRate,

      descentRateWithinLimit,

      descentAngleDeg: angle,

      flightPhase
    },

    waypointConstraints: waypointChecks,

    feasibility: {
      descentRateWithinLimit,
      waypointConstraintsPassed:
        waypointChecks.allPassed,
      enoughDistance:
        distanceToTODFromCurrentNm >=
          -VNAV_CONSTANTS.EPSILON,
      overall:
        descentRateWithinLimit &&
        waypointChecks.allPassed &&
        distanceToTODFromCurrentNm >=
          -VNAV_CONSTANTS.EPSILON
    },

    warnings
  };
}
