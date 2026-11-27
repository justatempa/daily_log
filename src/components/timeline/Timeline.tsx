"use client";

import {
  forwardRef,
  Fragment,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatTagGroups, parseTagGroups, serializeTagGroups, type TagGroup } from "@/utils/tags";
import { toLocalDayString } from "@/utils/datetime";
import { parseRichText } from "@/utils/hashtag";
import { splitByKeyword } from "@/utils/highlight";
import { api } from "@/utils/api";
import { LogImageGrid } from "@/components/image/LogImageGrid";
import type { LogImageInfo } from "@/utils/image";
import {
  Dialog,
  DialogButton,
  DialogFooter,
} from "@/components/ui/dialog";
import { confirm } from "@/components/ui/confirm";

type Reply = {
  id: string;
  content: string;
  date: Date;
};

export type LogItem = {
  id: string;
  content: string;
  date: Date;
  tags: string;
  isTodo: boolean;
  isTodoDone: boolean;
  replies?: Reply[];
  /** 该条日志附带的图片（有则显示缩略图，点开看压缩图 / 原图） */
  images?: LogImageInfo[];
  /** 本地乐观条目的同步状态：sending=发送中，failed=发送失败 */
  syncStatus?: "sending" | "failed";
};

export type TimelineHandle = {
  scrollToTop: () => void;
  scrollToBottom: () => void;
};

function formatTime(date: Date) {
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatDateTime(date: Date) {
  return date.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }) + " " + formatTime(date);
}

/** 文字流分组头：11月20日 · 星期四 */
function formatDayHeader(date: Date) {
  return (
    date.toLocaleDateString("zh-CN", { month: "long", day: "numeric" }) +
    " · " +
    date.toLocaleDateString("zh-CN", { weekday: "long" })
  );
}

/** 搜索命中的关键字：黄底高亮，不改字色，跨行（内联被折行）时每行都能着色 */
const KEYWORD_HIGHLIGHT_CLASS =
  "rounded-[2px] bg-yellow-200 px-[2px] [box-decoration-break:clone] dark:bg-yellow-300/35";

/**
 * 正文渲染器：先按 #hashtag 拆分，再在每段里按搜索关键字拆分，
 * 让 hashtag 的蓝色和搜索结果的高亮互不覆盖。
 */
function RichText({
  content,
  keyword,
  hashtagClassName = "text-indigo-600 font-semibold dark:text-indigo-300",
}: {
  content: string;
  keyword?: string;
  hashtagClassName?: string;
}) {
  return (
    <>
      {parseRichText(content).map((seg, segIndex) =>
        splitByKeyword(seg.text, keyword).map((part, partIndex) =>
          part.match ? (
            <span key={`${segIndex}-${partIndex}`} className={KEYWORD_HIGHLIGHT_CLASS}>
              {part.text}
            </span>
          ) : seg.isHashtag ? (
            <span key={`${segIndex}-${partIndex}`} className={hashtagClassName}>
              {part.text}
            </span>
          ) : (
            <span key={`${segIndex}-${partIndex}`}>{part.text}</span>
          ),
        ),
      )}
    </>
  );
}

const Timeline = forwardRef<TimelineHandle, {
  logs: LogItem[];
  privacyMode?: boolean;
  /** true 时按时间倒序（最新在前），用于搜索结果；默认 false 升序 */
  reverseSort?: boolean;
  /** true 时在每条日志上显示完整日期（跨天搜索用）；默认 false 只显示时分 */
  showDate?: boolean;
  /**
   * true（默认）时容器内部滚动（max-h-[60vh] overflow-y-auto），
   * false 时容器不做内部滚动，滚动交给页面（移动端整页滚动用）。
   */
  scrollable?: boolean;
  onToggleTodo: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdate: (id: string, content: string) => void;
  onUpdateTags: (id: string, tags: string) => void;
  onAddReply: (id: string, content: string) => void;
  onResend: (id: string) => void;
  scrollToBottomKey: number;
  /** 从相册等外部入口跳回来时，把这栋日志滚进视野并高亮几秒 */
  highlightLogId?: string | null;
  /**
   * true 时按天插入大日期分组头（跨天列表用，如搜索结果）；
   * 默认 false（仪表盘只看一天，页面已有日期头，不重复）。
   */
  groupByDate?: boolean;
  /** 搜索关键字：正文与评论里命中的文字用黄底高亮（为空则不处理） */
  highlightKeyword?: string;
}>(({
  logs,
  privacyMode = false,
  reverseSort = false,
  showDate = false,
  scrollable = true,
  groupByDate = false,
  highlightKeyword,
  onToggleTodo,
  onDelete,
  onUpdate,
  onUpdateTags,
  onAddReply,
  onResend,
  scrollToBottomKey,
  highlightLogId = null,
}, ref) => {
  const hasLogs = logs.length > 0;
  const sorted = useMemo(
    () =>
      [...logs].sort((a, b) =>
        reverseSort
          ? b.date.getTime() - a.date.getTime()
          : a.date.getTime() - b.date.getTime(),
      ),
    [logs, reverseSort],
  );
  // groupByDate 分组头的每日条数（key = 本地日期串）
  const dayCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of sorted) {
      const key = toLocalDayString(log.date);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [sorted]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [editingTagsId, setEditingTagsId] = useState<string | null>(null);
  const [selectedTagsForEdit, setSelectedTagsForEdit] = useState<Array<{ category: string; label: string }>>([]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(
    () => new Set(),
  );
  const [activeReplyId, setActiveReplyId] = useState<string | null>(null);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const replyInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { data: quickTags } = api.quickTag.list.useQuery();

  // 快捷标签按分类分组（编辑标签弹层使用，只展示未隐藏的标签）
  const groupedQuickTags = useMemo(() => {
    const map = new Map<string, { id: string; label: string }[]>();
    for (const item of quickTags ?? []) {
      if (item.hidden) continue;
      if (!map.has(item.categoryName)) {
        map.set(item.categoryName, []);
      }
      map.get(item.categoryName)!.push({ id: item.id, label: item.label });
    }
    return Array.from(map.entries()).map(([category, labels]) => ({
      category,
      labels,
    }));
  }, [quickTags]);

  useImperativeHandle(
    ref,
    () => ({
      scrollToTop: () => {
        if (scrollable) {
          containerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      },
      scrollToBottom: () => {
        if (scrollable) {
          const container = containerRef.current;
          if (container) {
            container.scrollTo({
              top: container.scrollHeight,
              behavior: "smooth",
            });
          }
        } else {
          window.scrollTo({
            top: document.documentElement.scrollHeight,
            behavior: "smooth",
          });
        }
      },
    }),
    [scrollable],
  );

  useEffect(() => {
    if (!scrollToBottomKey) return;
    if (scrollable) {
      const container = containerRef.current;
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
      }
    } else {
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [scrollToBottomKey, scrollable]);

  useEffect(() => {
    if (!activeReplyId) return;
    const input = replyInputRefs.current[activeReplyId];
    if (input) {
      input.focus();
      input.selectionStart = input.value.length;
      input.selectionEnd = input.value.length;
    }
  }, [activeReplyId]);

  // 只依赖「目标日志是否已加载」这个布尔值：日志列表后续刷新不会反复把页面滚回去
  const highlightReady = Boolean(
    highlightLogId && logs.some((log) => log.id === highlightLogId),
  );

  // 从相册跳回来：把目标日志滚到视野中间，并短暂高亮（只触发一次）
  useEffect(() => {
    if (!highlightLogId || !highlightReady) return;

    setActiveHighlightId(highlightLogId);
    const scrollTimer = setTimeout(() => {
      // 不把 URL 参数拼进 CSS 选择器：含引号或 ] 的 id 会让 querySelector 抛错。
      const nodes = containerRef.current?.querySelectorAll<HTMLElement>("[data-log-id]");
      const target = nodes
        ? Array.from(nodes).find((node) => node.dataset.logId === highlightLogId)
        : undefined;
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 120);
    const clearTimer = setTimeout(() => setActiveHighlightId(null), 3200);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [highlightLogId, highlightReady]);

  return (
    <div
      ref={containerRef}
      className={
        scrollable
          ? "max-h-[60vh] overflow-y-auto px-3"
          : "min-h-0"
      }
    >
      {hasLogs ? (
        <div className={scrollable ? "pb-24" : "pb-2"}>
          {sorted.map((log, index) => {
            const prev = index > 0 ? sorted[index - 1] : null;
            const newDay =
              groupByDate &&
              (!prev ||
                toLocalDayString(prev.date) !== toLocalDayString(log.date));
            return (
              <Fragment key={log.id}>
                {newDay && (
                  <header className="flex items-baseline gap-3 pb-1 pt-10 first:pt-0">
                    <h3 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                      {formatDayHeader(log.date)}
                    </h3>
                    <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500">
                      {dayCounts.get(toLocalDayString(log.date))} 条
                    </span>
                  </header>
                )}
            <div
              data-log-id={log.id}
              className={`relative -mx-3 border-b border-slate-100 px-3 py-4 transition-colors last:border-b-0 dark:border-slate-800/80 ${
                openMenuId === log.id ? "z-20" : ""
              } ${
                activeHighlightId === log.id
                  ? "bg-indigo-50/70 dark:bg-indigo-500/10"
                  : ""
              }`}
            >
          {!log.syncStatus && (
          <div className="absolute right-3 top-5">
            <button
              type="button"
              onClick={() => setOpenMenuId(openMenuId === log.id ? null : log.id)}
              aria-label="日志操作菜单"
              aria-expanded={openMenuId === log.id}
              className="text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z"
                />
              </svg>
            </button>
            {openMenuId === log.id && (
              <div className="absolute right-0 top-8 z-10 w-32 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTagsId(log.id);
                    const parsed = parseTagGroups(log.tags);
                    const selected: Array<{ category: string; label: string }> = [];
                    parsed.forEach((group) => {
                      group.labels.forEach((label) => {
                        selected.push({ category: group.category, label });
                      });
                    });
                    setSelectedTagsForEdit(selected);
                    setOpenMenuId(null);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700/60"
                >
                  标签
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpandedReplies((prev) => {
                      const next = new Set(prev);
                      if (next.has(log.id)) {
                        next.delete(log.id);
                        setActiveReplyId((current) =>
                          current === log.id ? null : current,
                        );
                      } else {
                        next.add(log.id);
                        setActiveReplyId(log.id);
                      }
                      return next;
                    });
                    setOpenMenuId(null);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700/60"
                >
                  {log.replies?.length ? (
                    expandedReplies.has(log.id) ? (
                      <>收起评论 {log.replies.length}</>
                    ) : (
                      <>展开评论 {log.replies.length}</>
                    )
                  ) : (
                    "评论"
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(log.id);
                    setEditingValue(log.content);
                    setOpenMenuId(null);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-700/60"
                >
                  编辑
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setOpenMenuId(null);
                    const ok = await confirm({
                      title: "删除这条日志？",
                      description: "删除后不可恢复，相关评论与图片也会一并删除。",
                      confirmText: "删除",
                      tone: "danger",
                    });
                    if (ok) onDelete(log.id);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-rose-500 hover:bg-slate-50 dark:text-rose-400 dark:hover:bg-slate-700/60"
                >
                  删除
                </button>
              </div>
            )}
          </div>
          )}
          <div className="flex items-start gap-4 pr-8">
            <time className="w-11 shrink-0 pt-1 text-sm tabular-nums text-slate-400 dark:text-slate-500">
              {formatTime(log.date)}
            </time>
            <div className="min-w-0 flex-1">
                {editingId === log.id ? (
                  <div className="space-y-2">
                    <label htmlFor={`edit-${log.id}`} className="sr-only">
                      编辑日志内容
                    </label>
                    <input
                      id={`edit-${log.id}`}
                      value={editingValue}
                      onChange={(event) => setEditingValue(event.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-500"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!editingValue.trim()) return;
                          onUpdate(log.id, editingValue.trim());
                          setEditingId(null);
                        }}
                        className="rounded-full bg-indigo-600 px-3 py-1 text-xs text-white hover:bg-indigo-500"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-500 hover:text-slate-700 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-2.5">
                      {log.isTodo ? (
                        <input
                          type="checkbox"
                          checked={log.isTodoDone}
                          onChange={() => onToggleTodo(log.id)}
                          disabled={log.syncStatus !== undefined}
                          className="mt-1.5 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900"
                          aria-label="完成 Todo"
                        />
                      ) : null}
                      {log.content ? (
                      <p
                        className={`min-w-0 flex-1 break-words whitespace-pre-wrap text-[15px] leading-relaxed font-medium text-slate-800 dark:text-slate-100 ${
                          log.isTodoDone ? "line-through opacity-60" : ""
                        } ${
                          privacyMode
                            ? "select-none blur-md"
                            : ""
                        }`}
                      >
                        <RichText
                          content={log.content}
                          keyword={highlightKeyword}
                        />
                      </p>
                    ) : (
                      <p
                        className={`min-w-0 flex-1 text-sm font-medium text-slate-500 dark:text-slate-400 ${
                          privacyMode ? "select-none blur-md" : ""
                        }`}
                      >
                        仅标签记录
                      </p>
                      )}
                    </div>
                    <LogImageGrid
                      images={log.images}
                      privacyMode={privacyMode}
                    />
                    {log.tags
                      ? (() => {
                          const formatted = formatTagGroups(
                            parseTagGroups(log.tags),
                          );
                          return formatted ? (
                            <p
                              className={`mt-2 text-xs text-slate-400 dark:text-slate-500 ${
                                privacyMode ? "select-none blur-md" : ""
                              }`}
                            >
                              {formatted}
                            </p>
                          ) : null;
                        })()
                      : null}
                    {log.syncStatus ? (
                      <div className="mt-2 flex items-center gap-2">
                        {log.syncStatus === "sending" ? (
                          <>
                            <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-500" />
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              发送中...
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-xs font-medium text-rose-500">
                              发送失败
                            </span>
                            <button
                              type="button"
                              onClick={() => onResend(log.id)}
                              className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-500 transition hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20"
                            >
                              重发
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
          </div>
          {log.replies && log.replies.length > 0 ? (
            <div className="mt-4 space-y-2 border-l-2 border-slate-100 pl-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <p className="text-xs tracking-[0.3em] text-slate-400 dark:text-slate-500">
                评论
              </p>
              {(expandedReplies.has(log.id)
                ? log.replies
                : [log.replies[log.replies.length - 1]]
              ).map((reply) =>
                reply ? (
                  <div
                    key={reply.id}
                    className="py-0.5"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {showDate ? formatDateTime(reply.date) : formatTime(reply.date)}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <span
                        className={
                          privacyMode ? "select-none blur-md" : undefined
                        }
                      >
                        <RichText
                          content={reply.content}
                          keyword={highlightKeyword}
                          hashtagClassName="text-indigo-600 font-medium dark:text-indigo-300"
                        />
                      </span>
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          ) : null}

          {activeReplyId === log.id ? (
            <div className="mt-4">
              <div className="flex items-end gap-2">
                <label htmlFor={`reply-${log.id}`} className="sr-only">
                  写评论
                </label>
                <textarea
                  id={`reply-${log.id}`}
                  ref={(node) => {
                    replyInputRefs.current[log.id] = node;
                  }}
                  value={replyDrafts[log.id] ?? ""}
                  onChange={(event) =>
                    setReplyDrafts((prev) => ({
                      ...prev,
                      [log.id]: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    // 中文输入法组词时按 Enter 是「选字」，不能当作发送。
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      const value = replyDrafts[log.id]?.trim();
                      if (!value) return;
                      onAddReply(log.id, value);
                      setReplyDrafts((prev) => ({ ...prev, [log.id]: "" }));
                    }
                  }}
                  placeholder="写评论..."
                  className="min-h-[64px] w-full resize-none border-b border-slate-200 bg-transparent px-0 py-2 text-xs text-slate-900 focus:border-indigo-400 focus:outline-none dark:border-slate-700 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const value = replyDrafts[log.id]?.trim();
                    if (!value) return;
                    onAddReply(log.id, value);
                    setReplyDrafts((prev) => ({ ...prev, [log.id]: "" }));
                  }}
                  className="shrink-0 rounded-md px-3 py-2 text-xs text-slate-500 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300"
                >
                  发送
                </button>
              </div>
            </div>
          ) : null}

          {editingTagsId === log.id ? (
            <Dialog
              open
              onClose={() => setEditingTagsId(null)}
              title="编辑标签"
              size="md"
              description={
                <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                  点击标签进行选择或取消选择
                </p>
              }
              footer={
                <DialogFooter>
                  <DialogButton
                    variant="primary"
                    onClick={() => {
                      const map = new Map<string, string[]>();
                      for (const item of selectedTagsForEdit) {
                        if (!map.has(item.category)) {
                          map.set(item.category, []);
                        }
                        map.get(item.category)?.push(item.label);
                      }
                      const tagGroups: TagGroup[] = Array.from(map.entries()).map(
                        ([category, labels]) => ({
                          category,
                          labels,
                        }),
                      );
                      onUpdateTags(log.id, serializeTagGroups(tagGroups));
                      setEditingTagsId(null);
                    }}
                  >
                    保存
                  </DialogButton>
                  <DialogButton
                    variant="secondary"
                    onClick={() => setEditingTagsId(null)}
                  >
                    取消
                  </DialogButton>
                </DialogFooter>
              }
            >
              <div className="max-h-[50vh] space-y-3 overflow-y-auto">
                  {groupedQuickTags.length > 0 ? (
                    groupedQuickTags.map(({ category, labels }) => (
                      <div key={category}>
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {category}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {labels.map((tag) => {
                            const isSelected = selectedTagsForEdit.some(
                              (item) =>
                                item.category === category &&
                                item.label === tag.label,
                            );
                            return (
                              <button
                                key={tag.id}
                                type="button"
                                onClick={() => {
                                  setSelectedTagsForEdit((prev) => {
                                    const exists = prev.find(
                                      (item) =>
                                        item.category === category &&
                                        item.label === tag.label,
                                    );
                                    if (exists) {
                                      return prev.filter(
                                        (item) =>
                                          item.category !== category ||
                                          item.label !== tag.label,
                                      );
                                    }
                                    return [...prev, { category, label: tag.label }];
                                  });
                                }}
                                aria-pressed={isSelected}
                                className={`rounded-full border px-3 py-1 text-xs transition ${
                                  isSelected
                                    ? "border-indigo-600 bg-indigo-50 text-indigo-600 dark:border-indigo-400 dark:bg-indigo-500/15 dark:text-indigo-300"
                                    : "border-slate-200 text-slate-500 hover:border-indigo-200 dark:border-slate-700 dark:text-slate-400 dark:hover:border-indigo-400"
                                }`}
                              >
                                {tag.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      没有可用的标签，请先在快捷输入中添加
                    </p>
                  )}
                </div>
            </Dialog>
          ) : null}
            </div>
              </Fragment>
            );
          })}
        </div>
      ) : (
        <div className="py-16 text-center text-slate-400 dark:text-slate-500">
          <p className="text-sm uppercase tracking-[0.3em]">暂无记录</p>
          <p className="mt-2 text-xs">点击底部输入区，记下第一条吧。</p>
        </div>
      )}
    </div>
  );
});

Timeline.displayName = "Timeline";

export default Timeline;