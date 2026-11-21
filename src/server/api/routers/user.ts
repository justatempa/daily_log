import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, protectedProcedure, router } from "@/server/api/trpc";
import { hash } from "bcryptjs";
import { generateApiToken } from "@/server/openapi/token";

export const userRouter = router({
  list: adminProcedure.query(({ ctx }) => {
    return ctx.db.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });
  }),
  create: adminProcedure
    .input(
      z.object({
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(6),
        role: z.enum(["ADMIN", "USER"]).default("USER"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const email = input.email.toLowerCase();
      const existing = await ctx.db.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "该邮箱已被使用" });
      }
      const passwordHash = await hash(input.password, 10);
      return ctx.db.user.create({
        data: {
          name: input.name,
          email,
          password: passwordHash,
          role: input.role,
        },
      });
    }),
  updateStatus: adminProcedure
    .input(z.object({ id: z.string(), isActive: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const currentUserId = ctx.session!.user.id;
      if (input.id === currentUserId && !input.isActive) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "不能停用当前登录的账号",
        });
      }

      if (!input.isActive) {
        const target = await ctx.db.user.findUnique({
          where: { id: input.id },
          select: { role: true, isActive: true },
        });
        if (!target) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        if (target.role === "ADMIN" && target.isActive) {
          const activeAdmins = await ctx.db.user.count({
            where: { role: "ADMIN", isActive: true },
          });
          if (activeAdmins <= 1) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "至少需要保留一个启用中的管理员",
            });
          }
        }
      }

      return ctx.db.user.update({
        where: { id: input.id },
        data: { isActive: input.isActive },
      });
    }),
  // 自定义 secretKey 入口已移除：令牌统一由 generateApiToken 生成随机值，
  // 避免用户设置弱值或与他人的令牌撞车（secretKey 列目前没有唯一约束）。
  getApiToken: protectedProcedure.query(async ({ ctx }) => {
    const user = await ctx.db.user.findUnique({
      where: { id: ctx.session!.user.id },
      select: { secretKey: true },
    });
    return { apiToken: user?.secretKey ?? null };
  }),
  generateApiToken: protectedProcedure.mutation(async ({ ctx }) => {
    const token = generateApiToken();
    await ctx.db.user.update({
      where: { id: ctx.session!.user.id },
      data: { secretKey: token },
    });
    return { apiToken: token };
  }),
  revokeApiToken: protectedProcedure.mutation(async ({ ctx }) => {
    await ctx.db.user.update({
      where: { id: ctx.session!.user.id },
      data: { secretKey: null },
    });
    return { apiToken: null };
  }),
});
