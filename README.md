# Daily Log

一个简洁的日志管理应用，用于记录日常笔记和待办事项。

## 功能特性

- **日志记录** - 添加、编辑、删除日志条目
- **待办事项** - 支持 Todo 任务管理，可标记完成状态
- **标签系统** - 快速标签功能，支持分类管理
- **日历视图** - 按日期筛选查看日志
- **AI 总结** - 配置多个 OpenAI 兼容提供商，每天 00:30 自动总结前一天，也可手动生成任意一天；结果作为带 `#AI总结` 标签的日志插入当天 23:59
- **Memos 集成** - 支持将日志同步到 Memos 服务
- **用户认证** - 基于 NextAuth 的登录系统
- **管理后台** - 用户管理（仅管理员）

## 技术栈

- **前端**: Next.js 14, React 18, Tailwind CSS
- **后端**: tRPC, Prisma
- **数据库**: SQLite
- **认证**: NextAuth.js

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

复制 `.env.example` 为 `.env`，**并替换其中所有 `REPLACE_ME` 值**：

```bash
cp .env.example .env
openssl rand -base64 32   # 生成 NEXTAUTH_SECRET
```

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | SQLite 路径。本地为 `file:./dev.db`；容器部署**必须**为 `file:/app/db.sqlite`（挂载卷），否则容器重建会丢数据 |
| `NEXTAUTH_SECRET` | JWT 签名密钥，必须随机生成；占位值或弱值在生产启动时会被拒绝 |
| `NEXTAUTH_URL` | 实际对外地址：本地 `http://localhost:3000`，生产 `https://<域名>` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | 初始管理员；密码至少 12 位且不能是占位值，否则 `db:seed` 拒绝执行 |
| `NEXT_PUBLIC_MEMOS_API_URL` | 可选，前端直连的 Memos API；需同步加入 nginx CSP 的 `connect-src` |
| `NEXT_PUBLIC_API_TIMEOUT_MS` | 可选，前端请求超时 |
| `BARK_SERVER_URL` / `BARK_DEVICE_KEY` | 可选，自动 AI 总结完成后的 iOS 推送 |
| `UPLOAD_DIR` | 可选，图片目录；容器固定 `/app/uploads` |
| `AI_ALLOW_HTTP_BASEURL` | 可选，默认强制 AI 提供商使用 https；仅内网自建 http 服务才设为 `true` |

> 安全提示：`.env` 已被 gitignore 忽略，部署脚本不会自动生成含弱密钥的配置。`start.sh` 与部署流水线会在启动前校验 `NEXTAUTH_SECRET`、`NEXTAUTH_URL`、`DATABASE_URL`，不合规直接退出；线上请定期轮换密钥并保留 `db.sqlite` 备份。

### 3. 初始化数据库

```bash
npm run db:push    # 创建数据库表
npm run db:seed    # 创建管理员账户
```

### 4. 启动开发服务器

```bash
npm run dev
```

访问 http://localhost:3000

## AI 总结

入口：右上角用户下拉菜单 →「AI 总结配置」（`/settings/ai`）。

- **提供商**：可添加多个 OpenAI 兼容服务（名称 / 接口地址 / API Key / 模型），一个提供商对应一个模型，可启用或停用。总结时按添加顺序依次尝试，某个提供商报错会继续下一个；全部失败则本次总结失败。
- **提示词**：内置默认提示词，可用 `{{date}}`、`{{logs}}` 占位符；支持一键恢复默认。
- **自动总结**：默认每天 00:30（`Asia/Shanghai`）总结前一天，可在页面调整开关、时分和时区。服务在到点时未运行会在启动后补跑一次。
- **手动生成**：主页标题右侧与移动端工具栏的「AI 总结」按钮，对日历当前选中的日期生成；配置页也可选择任意日期生成。
- **结果写入**：总结内容写入被总结当天 `23:59` 的一条日志，并带 `#AI总结` 标签；重新生成会替换当天已有的 AI 总结。总结输入会排除所有带 `#AI总结` 的日志与评论。
- **调用历史**：配置页按每次总结分组、分页展示每个提供商的耗时、成功/失败原因以及模型返回内容；每条记录可对目标日期「重新生成这天」。
- **Bark 推送**：仅自动总结成功后推送（主页/配置页手动生成不推送），分组固定为 `daily-log`。标题为「AI 总结完成 · 日期」，正文为提供商、耗时和总结开头摘要，正文控制在 200 字内，完整内容点开应用查看。需配置 `BARK_SERVER_URL` 与 `BARK_DEVICE_KEY`，未配置时自动跳过。

> 部署环境使用「镜像 + 宿主机挂载 SQLite」，流水线不执行 `prisma migrate`。AI 表与 `Log.source` 由 `src/server/ai/ensure-schema.ts` 在服务**启动阶段**幂等补齐（`src/instrumentation.ts` 触发，构建阶段跳过），每个请求不再重复执行 DDL。部署前必须先在服务器创建 `/opt/daily-log/.env`（含强随机 `NEXTAUTH_SECRET`），流水线会校验配置并用 `-e` 覆盖 `NEXTAUTH_URL` / `DATABASE_URL`；容器端口只绑 `127.0.0.1`，由 nginx 提供 TLS。每次部署会先备份 `db.sqlite` 并做就绪检查。

## 可用脚本

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 构建生产版本 |
| `npm run start` | 启动生产服务器 |
| `npm run lint` | 运行代码检查 |
| `npm test` | 零依赖单元测试（图片 / 日期 / AI 地址与提示词 / hashtag 等纯函数） |
| `npm run db:push` | 更新数据库 schema |
| `npm run db:generate` | 生成 Prisma Client |
| `npm run db:seed` | 初始化数据库数据 |

## 项目结构

```
src/
├── app/                    # Next.js App Router
│   ├── (auth)/login/       # 登录页面
│   ├── (dashboard)/        # 主界面
│   │   ├── admin/users/    # 用户管理
│   │   ├── settings/ai/    # AI 总结配置
│   │   └── page.tsx        # 日志管理主页
│   └── api/                # API 路由
│       ├── ai/             # AI 总结 / 提供商测试
│       ├── auth/           # NextAuth 认证
│       ├── trpc/           # tRPC 路由
│       └── open/log/       # OpenAPI 路由
├── components/             # React 组件
│   ├── ai/                 # AI 调用历史
│   ├── calendar/           # 日历组件
│   ├── quick-input/        # 快速标签输入
│   └── timeline/           # 日志时间线
├── server/                 # 服务端代码
│   ├── ai/                 # 提供商调用、总结流程、定时任务、建表补丁
│   ├── api/routers/        # tRPC 路由
│   ├── auth.ts             # 认证配置
│   └── db.ts               # 数据库连接
├── instrumentation.ts      # 启动钩子（补表结构 + 启动总结调度）
├── utils/                  # 工具函数
└── types/                  # 类型定义
prisma/
├── schema.prisma           # 数据库 schema
└── seed.ts                 # 初始化数据脚本
```

> 根目录 `index.html` 是早期 CDN Tailwind 静态原型，已不参与 Next.js 路由、也不进镜像构建（见 `.dockerignore`），仅作历史快照保留，改动应用时无需同步。

## 许可证

MIT