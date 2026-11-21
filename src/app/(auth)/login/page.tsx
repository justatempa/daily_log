"use client";

import { signIn, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export default function LoginPage() {
  const router = useRouter();
  const { status } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (status === "authenticated") {
      router.replace("/");
    }
  }, [status, router]);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (!result?.ok) {
        setError("邮箱或密码错误，或账户未激活。");
      } else {
        router.replace("/");
      }
    } catch {
      // 网络异常等情况下也要复位按钮，否则会永久停在「登录中…」
      setError("登录失败，请检查网络后重试。");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-indigo-600 px-6 text-white">
      <div className="mx-auto w-full max-w-md py-16">
        <div className="mb-10">
          <p className="text-xs uppercase tracking-[0.3em] text-white/60">Daily Log</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight">欢迎回来</h1>
          <p className="mt-2 text-sm text-white/70">
            登录以访问你的日志时间线。
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-6">
          <div className="space-y-2">
            <label htmlFor="login-email" className="text-xs uppercase tracking-widest text-white/60">
              邮箱
            </label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full border-b border-white/30 bg-transparent px-1 py-3 text-sm text-white placeholder:text-white/40 focus:border-white focus:outline-none"
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="login-password" className="text-xs uppercase tracking-widest text-white/60">
              密码
            </label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full border-b border-white/30 bg-transparent px-1 py-3 text-sm text-white placeholder:text-white/40 focus:border-white focus:outline-none"
              placeholder="输入密码"
              autoComplete="current-password"
              required
            />
          </div>

          {error ? (
            <p className="text-sm text-rose-100" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-white px-4 py-3 text-sm font-semibold text-indigo-600 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isSubmitting ? "登录中…" : "登录"}
          </button>
        </form>
      </div>
    </div>
  );
}
