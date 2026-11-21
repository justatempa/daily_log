import { TRPCError, initTRPC } from "@trpc/server";
import superjson from "superjson";
import { getServerSession } from "next-auth";
import type { Session } from "next-auth";
import { authOptions } from "@/server/auth";
import { db } from "@/server/db";

export const createTRPCContext = async (): Promise<{
  db: typeof db;
  session: Session | null;
}> => {
  const session = (await getServerSession(authOptions)) as Session | null;
  // 表结构统一由 src/instrumentation.ts 在启动时补齐一次，不再每请求执行 DDL。
  return { db, session };
};

const t = initTRPC.context<typeof createTRPCContext>().create({
  transformer: superjson,
});

/** 已签发的 JWT 里缓存的 role/isActive 可能已过期，因此每次请求都回查数据库。 */
const assertActiveUser = async (ctx: Awaited<ReturnType<typeof createTRPCContext>>) => {
  const sessionUser = ctx.session?.user;
  if (!sessionUser?.id) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  const dbUser = await ctx.db.user.findUnique({
    where: { id: sessionUser.id },
    select: { id: true, role: true, isActive: true },
  });
  if (!dbUser || !dbUser.isActive) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "账号不存在或已停用，请重新登录",
    });
  }
  return dbUser;
};

const isAuthed = t.middleware(async ({ ctx, next }) => {
  const dbUser = await assertActiveUser(ctx);
  return next({ ctx: { ...ctx, dbUser } });
});

const isAdmin = t.middleware(async ({ ctx, next }) => {
  // 管理接口先完成认证（返回 401），再判断角色（返回 403）。
  const dbUser = await assertActiveUser(ctx);
  if (dbUser.role !== "ADMIN") {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next({ ctx: { ...ctx, dbUser } });
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(isAuthed);
export const adminProcedure = t.procedure.use(isAdmin);
