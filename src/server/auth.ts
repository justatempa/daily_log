import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { db } from "@/server/db";

// 进程内登录失败限流：NextAuth CredentialsProvider 的 authorize 拿不到请求 IP，
// 因此按邮箱做失败计数与锁定。多实例部署时仍需网关层限流配合。
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const loginFailures = new Map<string, { count: number; lockedUntil: number }>();

function loginLocked(email: string): boolean {
  const state = loginFailures.get(email);
  if (!state) return false;
  if (state.lockedUntil <= Date.now()) {
    loginFailures.delete(email);
    return false;
  }
  return state.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(email: string): void {
  const now = Date.now();
  const state = loginFailures.get(email);
  if (!state || state.lockedUntil <= now) {
    loginFailures.set(email, { count: 1, lockedUntil: now + LOGIN_LOCK_MS });
    return;
  }
  const count = state.count + 1;
  loginFailures.set(email, {
    count,
    lockedUntil: count >= LOGIN_MAX_FAILURES ? now + LOGIN_LOCK_MS : state.lockedUntil,
  });
}

function clearLoginFailures(email: string): void {
  loginFailures.delete(email);
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        // 运行时兜底：弱/占位密钥会让你能伪造会话，直接拒绝认证。
        // 放在 authorize 内而不是模块顶层，避免构建阶段因缺少 .env 而失败。
        const secret = process.env.NEXTAUTH_SECRET;
        if (
          !secret ||
          secret.length < 32 ||
          /^(change-me|replace_me|secret|test)/i.test(secret)
        ) {
          throw new Error(
            "NEXTAUTH_SECRET 未配置或为弱值，请用 openssl rand -base64 32 生成后写入 .env",
          );
        }

        const email = credentials?.email?.toLowerCase().trim();
        const password = credentials?.password;

        if (!email || !password) {
          return null;
        }
        if (loginLocked(email)) {
          console.warn(`[auth] login temporarily locked for ${email}`);
          return null;
        }

        const user = await db.user.findUnique({ where: { email } });
        if (!user || !user.isActive) {
          recordLoginFailure(email);
          return null;
        }

        const isValid = await compare(password, user.password);
        if (!isValid) {
          recordLoginFailure(email);
          return null;
        }

        clearLoginFailures(email);
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        const role = (user as { role?: string }).role;
        token.role = role === "ADMIN" || role === "USER" ? role : undefined;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = (token.role as "ADMIN" | "USER") ?? "USER";
      }
      return session;
    },
  },
};
