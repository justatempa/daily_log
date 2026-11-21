import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/server/auth";
import { db } from "@/server/db";
import { AiSummaryError, summarizeDay } from "@/server/ai/summary";
import { isValidDayString } from "@/utils/datetime";

/** AI 调用可能持续一段时间，使用 Node runtime，且不受默认 15s 前端超时影响 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 进程内限流：避免高频/并发点击触发重复的模型调用与重复扣费。
const MIN_INTERVAL_MS = 10_000;
const lastManualRun = new Map<string, number>();

function allowRun(key: string): boolean {
  const now = Date.now();
  const last = lastManualRun.get(key) ?? 0;
  if (now - last < MIN_INTERVAL_MS) return false;
  if (lastManualRun.size > 500) {
    for (const [k, value] of lastManualRun) {
      if (now - value > MIN_INTERVAL_MS * 6) lastManualRun.delete(k);
    }
  }
  lastManualRun.set(key, now);
  return true;
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { ok: false, error: "请先登录" },
      { status: 401 },
    );
  }

  // JWT 中不含账号状态，停用账号的旧 token 不应还能触发付费模型调用。
  const account = await db.user.findUnique({
    where: { id: session.user.id },
    select: { isActive: true },
  });
  if (!account?.isActive) {
    return NextResponse.json(
      { ok: false, error: "账号已停用，请重新登录" },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "请求体不是合法 JSON" },
      { status: 400 },
    );
  }

  const rawDay =
    body && typeof body === "object" && "day" in body
      ? (body as { day?: unknown }).day
      : undefined;
  const day = typeof rawDay === "string" ? rawDay.trim() : "";
  if (!isValidDayString(day)) {
    return NextResponse.json(
      { ok: false, error: "请提供有效的日期（YYYY-MM-DD）" },
      { status: 400 },
    );
  }

  if (!allowRun(`${session.user.id}:${day}`)) {
    return NextResponse.json(
      { ok: false, error: "操作过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": "10" } },
    );
  }

  try {
    const result = await summarizeDay({
      userId: session.user.id,
      day,
      trigger: "MANUAL",
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AiSummaryError) {
      return NextResponse.json(
        {
          ok: false,
          code: error.code,
          error: error.message,
          attempts: error.attempts,
        },
        { status: error.code === "ALL_FAILED" ? 502 : 400 },
      );
    }
    // 底层 DB / 网络错误可能含内部路径与上游响应体，只留在服务端日志。
    console.error("[ai-summary] manual summary error", error);
    return NextResponse.json(
      { ok: false, error: "生成失败，请稍后重试或查看服务端日志" },
      { status: 500 },
    );
  }
}
