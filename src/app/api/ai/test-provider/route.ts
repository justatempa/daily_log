import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/server/auth";
import { db } from "@/server/db";
import { testAiProvider } from "@/server/ai/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 进程内限流：避免登录用户高频触发对任意自填 baseUrl 的外呼。
const MIN_INTERVAL_MS = 3_000;
const lastTestAt = new Map<string, number>();

function allowTest(userId: string): boolean {
  const now = Date.now();
  const last = lastTestAt.get(userId) ?? 0;
  if (now - last < MIN_INTERVAL_MS) return false;
  if (lastTestAt.size > 500) {
    for (const [key, value] of lastTestAt) {
      if (now - value > MIN_INTERVAL_MS * 20) lastTestAt.delete(key);
    }
  }
  lastTestAt.set(userId, now);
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

  const rawId =
    body && typeof body === "object" && "providerId" in body
      ? (body as { providerId?: unknown }).providerId
      : undefined;
  const providerId = typeof rawId === "string" ? rawId.trim() : "";
  if (!providerId) {
    return NextResponse.json(
      { ok: false, error: "缺少 providerId" },
      { status: 400 },
    );
  }

  if (!allowTest(session.user.id)) {
    return NextResponse.json(
      { ok: false, error: "测试过于频繁，请稍后再试" },
      { status: 429, headers: { "Retry-After": "3" } },
    );
  }

  const result = await testAiProvider(session.user.id, providerId);
  return NextResponse.json(result);
}
