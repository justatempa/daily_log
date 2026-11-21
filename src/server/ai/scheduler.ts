import { db } from "@/server/db";
import {
  addDaysToDayString,
  getZonedParts,
  isValidTimeZone,
  toZonedDayString,
} from "@/utils/datetime";
import { notifyAutoSummaryBark } from "./bark";
import {
  DEFAULT_TIMEZONE,
  DEFAULT_SCHEDULE_HOUR,
  DEFAULT_SCHEDULE_MINUTE,
} from "./config";
import { DEFAULT_AI_PROMPT } from "./default-prompt";
import { summarizeDay } from "./summary";

/**
 * 每日自动总结调度器。
 *
 * 进程内每分钟检查一次，按用户配置的时区判断「是否已过计划时间且当天还没跑过」。
 * 跨进程去重不依赖模块级布尔，而是数据库的条件更新：只有成功把
 * lastAutoRunDay 从旧值改成 nowDay 的进程才执行总结。
 * 失败会回滚占位并允许有限次重试，避免「模型/DB 偶发失败后当天永不补跑」。
 */
let started = false;
let tickRunning = false;

const MAX_AUTO_RETRIES_PER_DAY = 3;
const autoFailures = new Map<string, { day: string; count: number }>();

function log(message: string, ...rest: unknown[]) {
  console.log(`[ai-summary] ${message}`, ...rest);
}

export function startAiSummaryScheduler(): void {
  if (started) return;
  started = true;
  log("scheduler started (check every 60s)");

  const timer = setInterval(() => {
    void tick();
  }, 60_000);
  timer.unref?.();

  const bootTimer = setTimeout(() => {
    void tick();
  }, 8_000);
  bootTimer.unref?.();
}

/** 原子占位：多进程/并发 tick 中最多一个能拿到执行权。 */
async function claimDay(userId: string, nowDay: string): Promise<boolean> {
  await db.aiSetting.upsert({
    where: { userId },
    update: {},
    create: { userId, prompt: DEFAULT_AI_PROMPT },
  });

  const claimed = await db.aiSetting.updateMany({
    where: {
      userId,
      OR: [{ lastAutoRunDay: null }, { lastAutoRunDay: { not: nowDay } }],
    },
    data: { lastAutoRunDay: nowDay },
  });
  return claimed.count > 0;
}

/** 失败时回滚占位，让下一次 tick 可以重试。 */
async function releaseDay(userId: string, nowDay: string): Promise<void> {
  await db.aiSetting.updateMany({
    where: { userId, lastAutoRunDay: nowDay },
    data: { lastAutoRunDay: null },
  });
}

async function tick(): Promise<void> {
  if (tickRunning) return;
  tickRunning = true;

  try {
    const users = await db.user.findMany({
      where: {
        isActive: true,
        aiProviders: { some: { enabled: true } },
      },
      select: { id: true, aiSetting: true },
    });

    if (users.length === 0) return;

    for (const user of users) {
      const setting = user.aiSetting;
      if (setting && !setting.autoEnabled) continue;

      const timeZone =
        setting?.timezone && isValidTimeZone(setting.timezone)
          ? setting.timezone
          : DEFAULT_TIMEZONE;
      const scheduleHour = setting?.scheduleHour ?? DEFAULT_SCHEDULE_HOUR;
      const scheduleMinute =
        setting?.scheduleMinute ?? DEFAULT_SCHEDULE_MINUTE;

      const now = new Date();
      let nowDay: string;
      let nowParts: ReturnType<typeof getZonedParts>;
      try {
        nowDay = toZonedDayString(now, timeZone);
        nowParts = getZonedParts(now, timeZone);
      } catch (error) {
        log("invalid timezone, skipped", { userId: user.id, timeZone, error });
        continue;
      }

      const nowMinutes = nowParts.hour * 60 + nowParts.minute;
      const targetMinutes = scheduleHour * 60 + scheduleMinute;
      if (nowMinutes < targetMinutes) continue;
      if (setting?.lastAutoRunDay === nowDay) continue;

      const failure = autoFailures.get(user.id);
      const failureCount = failure?.day === nowDay ? failure.count : 0;
      if (failureCount >= MAX_AUTO_RETRIES_PER_DAY) {
        // 达到重试上限：写回占位停止当天重试，避免每分钟反复调用付费模型。
        await db.aiSetting.updateMany({
          where: { userId: user.id },
          data: { lastAutoRunDay: nowDay },
        });
        log("auto summary retry limit reached", { userId: user.id, nowDay });
        continue;
      }

      if (!(await claimDay(user.id, nowDay))) {
        // 另一个进程已经占位，本次跳过。
        continue;
      }

      const targetDay = addDaysToDayString(nowDay, -1);
      log("auto summary start", {
        userId: user.id,
        targetDay,
        timeZone,
      });

      try {
        const result = await summarizeDay({
          userId: user.id,
          day: targetDay,
          trigger: "AUTO",
        });
        log("auto summary success", {
          userId: user.id,
          targetDay,
          provider: result.providerName,
          durationMs: result.durationMs,
        });
        // 推送失败不能触发上面的重试分支，否则会重复调用模型。
        try {
          await notifyAutoSummaryBark({
            day: targetDay,
            providerName: result.providerName,
            content: result.content,
            durationMs: result.durationMs,
          });
        } catch (error) {
          log("bark notify failed", {
            userId: user.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        autoFailures.delete(user.id);
      } catch (error) {
        await releaseDay(user.id, nowDay);
        autoFailures.set(user.id, {
          day: nowDay,
          count: failureCount + 1,
        });
        log("auto summary failed, will retry", {
          userId: user.id,
          targetDay,
          attempt: failureCount + 1,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } catch (error) {
    log("scheduler tick error", error);
  } finally {
    tickRunning = false;
  }
}
