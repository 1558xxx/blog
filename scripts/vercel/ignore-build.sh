#!/usr/bin/env bash
# Vercel 的“忽略构建步骤”脚本（对应 vercel.json → ignoreCommand）。
# 退出码 0 = 跳过本次构建，退出码 1 = 执行构建。
#
# 本项目固定使用 Turbo 机器构建，而 Vercel 无法按环境单独指定机器配置，
# 因此将 Preview（预览环境）构建改为按需触发：
#   - production（main 分支）始终触发构建；
#   - indexnow-state 记录分支永不触发构建；
#   - 其他分支推送仅当提交信息包含 "[preview]" 时才构建预览环境，平时请先本地预览（bun dev / bun run preview:local）。
# 通过 `vercel deploy` 命令或控制台“Redeploy”触发的部署不受此脚本影响。

if [ "$VERCEL_GIT_COMMIT_REF" = "indexnow-state" ]; then
  echo "Skip: indexnow-state branch."
  exit 0
fi

if [ "$VERCEL_ENV" = "production" ]; then
  echo "Build: production."
  exit 1
fi

case "$VERCEL_GIT_COMMIT_MESSAGE" in
  *"[preview]"*)
    echo "Build: [preview] requested in the commit message."
    exit 1
    ;;
esac

echo "Skip: preview builds are opt-in. Add [preview] to the commit message to build one."
exit 0
