/**
 * Next.js 启动钩子：校验运行环境、确保 AI 表结构存在，并启动每日总结调度器。
 *
 * 只在 Node.js runtime 的「服务运行阶段」执行。构建阶段（npm run build）跳过，
 * 避免构建机对 DATABASE_URL 指向的库跑 DDL，或在构建进程里启动定时器。
 * 生产环境的密钥强校验由部署脚本在启动前完成（见 start.sh / deploy-main.yml），
 * 这里只做告警，保证任何构建阶段都不会因环境变量缺失而失败。
 */
const BUILD_PHASES = new Set([
  "phase-production-build",
  "phase-development-build",
]);

const WEAK_SECRET_PREFIXES = /^(change-me|replace_me|secret|test)/i;

function warnAboutRuntimeEnv(): void {
  const secret = process.env.NEXTAUTH_SECRET;
  const weak =
    !secret || secret.length < 32 || WEAK_SECRET_PREFIXES.test(secret);
  if (weak) {
    console.error(
      "[startup] NEXTAUTH_SECRET 缺失、过短或为占位值。请用 openssl rand -base64 32 生成随机密钥后写入 .env；认证请求将被拒绝。",
    );
  }
  if (!process.env.NEXTAUTH_URL && process.env.NODE_ENV === "production") {
    console.error("[startup] NEXTAUTH_URL 未配置，NextAuth 回调地址可能不正确。");
  }
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (BUILD_PHASES.has(process.env.NEXT_PHASE ?? "")) return;

  warnAboutRuntimeEnv();

  // 构建阶段通常没有 DATABASE_URL；没有它就不要碰数据库，也不要启动调度器。
  if (!process.env.DATABASE_URL) {
    console.warn("[startup] DATABASE_URL 未配置，跳过表结构补齐与总结调度器。");
    return;
  }

  // 表结构只在启动时幂等补齐一次；各请求路径不再重复执行 DDL。
  try {
    const { ensureAiSchema } = await import("./server/ai/ensure-schema");
    await ensureAiSchema();
    console.log("[ai-summary] schema ensured");
  } catch (error) {
    console.error("[ai-summary] schema ensure failed", error);
  }

  try {
    const { startAiSummaryScheduler } = await import("./server/ai/scheduler");
    startAiSummaryScheduler();
  } catch (error) {
    console.error("[ai-summary] scheduler start failed", error);
  }
}
