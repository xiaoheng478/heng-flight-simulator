#!/usr/bin/env bash
# 一键本地/CI 自检（等价于原计划的 GitHub Actions 任务）
set -e
for f in $(find js -name '*.js'); do node --check "$f"; done
for t in $(find tests -name '*.mjs'); do node --check "$t"; done
node scripts/check-assets.mjs
node tests/fdm.test.mjs
node tests/straight.test.mjs
node tests/phase.test.mjs
node tests/physics.test.mjs
node tests/v4-systems.test.mjs
node tests/v3-acceptance.test.mjs
node tests/scene-lint.test.mjs
node tests/vnav.test.mjs
node tests/input.test.mjs
node tests/audio.test.mjs
echo "全部检查通过"
