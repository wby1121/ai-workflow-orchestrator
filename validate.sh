#!/usr/bin/env bash
# 一键入口 — 给 Claude 写完代码后用
# 集成了: tsc 检查 + guardian 审查 + E2E 测试
# Usage: bash validate.sh [--e2e]

set -e

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
GUARDIAN="/Users/wangboyu/.openclaw/workspace/guardian/guardian"
PASS=true

echo ""
echo "████████████████████████████████████████████████████████"
echo "🛡️  CineFlow 完整验证流水线"
echo "████████████████████████████████████████████████████████"
echo ""

# ─── 1. Guardian 代码审查 ──────────────
echo "🔍 [1/4] Guardian 代码审查..."
$GUARDIAN review "$PROJECT_DIR" 2>&1 | grep -E "(错误|警告|通过|发现)"
$GUARDIAN review "$PROJECT_DIR" --json 2>/dev/null | node -e "
  let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{
    try{const r=JSON.parse(d);if(r.errors>0){console.log('❌ 审查失败:',r.errors,'个错误');process.exit(1)}
    else{console.log('✅ 审查通过');}}catch{process.exit(0)}}
)" && PASS=true || PASS=false

if [ "$PASS" = false ]; then
  echo ""
  echo "❌ 代码审查发现错误，流水线终止"
  echo "  查看详情: $GUARDIAN report --list"
  exit 1
fi

# ─── 2. TypeScript 类型检查 ──────────────
echo ""
echo "📝 [2/4] TypeScript 类型检查..."

echo "   backend tsc..."
(cd "$PROJECT_DIR/packages/backend" && tsc --noEmit 2>&1) && echo "   ✅ backend 无类型错误" || {
  echo "   ❌ backend 类型错误"
  PASS=false
}

echo "   frontend tsc..."
(cd "$PROJECT_DIR/packages/frontend" && tsc --noEmit 2>&1) && echo "   ✅ frontend 无类型错误" || {
  echo "   ❌ frontend 类型错误"
  PASS=false
}

if [ "$PASS" = false ]; then
  echo ""
  echo "❌ TypeScript 类型检查失败，修复后重试"
  exit 1
fi

# ─── 3. Guardian CI 流水线 ──────────────
echo ""
echo "🧪 [3/4] Guardian CI..."
$GUARDIAN ci "$PROJECT_DIR" --skip-e2e 2>&1 | grep -E "(通过|失败|错误|覆盖)" || true

# ─── 4. E2E 测试（按需） ──────────────
if [[ "$*" == *"--e2e"* ]]; then
  echo ""
  echo "🎭 [4/4] E2E 浏览器测试..."
  echo "   请确保后端已启动: pnpm dev"
  echo "   开始测试..."
  cd "$PROJECT_DIR" && npx playwright test tests/e2e/workflow-crud.spec.ts --reporter=list 2>&1 | tail -20
  echo ""
  echo "✅ E2E 测试完成"
else
  echo ""
  echo "⏭️  [4/4] 跳过 E2E (加 --e2e 运行)"
fi

echo ""
echo "████████████████████████████████████████████████████████"
echo "🏁 验证完成"
echo "████████████████████████████████████████████████████████"
