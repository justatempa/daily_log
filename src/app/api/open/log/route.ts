import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { getApiTokenFromRequest } from "@/server/openapi/token";

const MAX_CONTENT_LENGTH = 20_000;
const MAX_TAGS_LENGTH = 2_000;

const bodySchema = z.object({
  content: z.string().max(MAX_CONTENT_LENGTH).optional().default(""),
  tags: z.string().max(MAX_TAGS_LENGTH).optional().default(""),
  date: z.union([z.string(), z.number()]).optional(),
  isTodo: z.boolean().optional().default(false),
});

/**
 * 进程内限流：按「来源 IP + token 摘要」计数，避免外部接口被用来爆破 secretKey。
 * 多实例部署时仍需网关层限流配合；进程重启会清空计数。
 */
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const RATE_BLOCK_MS = 5 * 60_000;
type RateState = { count: number; windowStart: number; blockedUntil: number };
const rateStates = new Map<string, RateState>();

function rateKey(req: Request, token: string): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || req.headers.get("x-real-ip") || "unknown";
  const tokenHash = createHash("sha256").update(token).digest("hex").slice(0, 16);
  return `${ip}:${tokenHash}`;
}

function allowRequest(key: string): boolean {
  const now = Date.now();
  const state = rateStates.get(key);

  if (rateStates.size > 1000) {
    for (const [k, value] of rateStates) {
      if (now - value.windowStart > RATE_BLOCK_MS) rateStates.delete(k);
    }
  }

  if (state && state.blockedUntil > now) return false;
  if (!state || now - state.windowStart >= RATE_WINDOW_MS) {
    rateStates.set(key, { count: 1, windowStart: now, blockedUntil: 0 });
    return true;
  }
  if (state.count >= RATE_MAX_REQUESTS) {
    state.blockedUntil = now + RATE_BLOCK_MS;
    return false;
  }
  state.count += 1;
  return true;
}

const parseDateInput = (value: string | number | undefined) => {
  if (value === undefined || value === null || value === "") {
    return new Date();
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
};

export async function POST(req: Request) {
  const token = getApiTokenFromRequest(req);
  if (!token) {
    return NextResponse.json(
      { error: "Missing API token." },
      { status: 401 },
    );
  }

  // 无效 token 也计入限流，防止对 secretKey 的持续爆破。
  if (!allowRequest(rateKey(req, token))) {
    return NextResponse.json(
      { error: "Too many requests. Please retry later." },
      { status: 429, headers: { "Retry-After": "300" } },
    );
  }

  const user = await db.user.findFirst({
    where: { secretKey: token, isActive: true },
    select: { id: true },
  });

  if (!user) {
    return NextResponse.json({ error: "Invalid API token." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const content = parsed.data.content.trim();
  const tags = parsed.data.tags.trim();
  if (!content && !tags) {
    return NextResponse.json(
      { error: "content or tags required." },
      { status: 400 },
    );
  }

  const date = parseDateInput(parsed.data.date);
  if (!date) {
    return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  }

  const log = await db.log.create({
    data: {
      userId: user.id,
      content,
      tags,
      date,
      isTodo: parsed.data.isTodo,
      isTodoDone: false,
    },
  });

  return NextResponse.json({ id: log.id }, { status: 201 });
}
