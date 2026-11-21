import type { Config } from "tailwindcss";

/**
 * 主色：克莱因蓝 #2B47FF（参考 minimal.gallery 的 Jaytel 案例）。
 * 通过重映射 Tailwind 的 indigo 色板全局生效——代码中的 indigo-* 类名
 * 全部保留，只替换底层色值；600 即主色，500/400 依次变浅（用于 hover）。
 */
const klein = {
  50: "#EEF1FF",
  100: "#E0E5FF",
  200: "#C6D0FF",
  300: "#A3B1FF",
  400: "#7C8FFF",
  500: "#5566FF",
  600: "#2B47FF",
  700: "#2340E8",
  800: "#1E36C4",
  900: "#1E33A0",
  950: "#141F5E",
};

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
  ],
  darkMode: "media",
  theme: {
    extend: {
      colors: {
        // indigo 整板重映射为克莱因蓝，主按钮/链接/高亮全部随之换色
        indigo: klein,
        primary: klein[600],
        secondary: klein[400],
        neutral: "#FAFAFA",
        dark: "#1E293B",
      },
    },
  },
  plugins: [],
};

export default config;
