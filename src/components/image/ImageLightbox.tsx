"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogButton, DialogFooter } from "@/components/ui/dialog";
import { formatBytes, imageUrl, type LogImageInfo } from "@/utils/image";

/**
 * 日志图片墙与相册共用的大图查看器：默认看压缩图，可切原图、前后翻页。
 * 下标由外部持有（点缩略图 / 关闭都要改），「是否看原图」是内部状态。
 */
type LightboxProps<T extends LogImageInfo> = {
  images: T[];
  activeIndex: number | null;
  onIndexChange: (index: number | null) => void;
  title: (active: T, index: number) => string;
  /** 相册额外要的「看这天 / 看这条日志」等入口 */
  footerExtra?: (active: T) => ReactNode;
};

function NavButton({
  side,
  onClick,
}: {
  side: "left" | "right";
  onClick: () => void;
}) {
  const left = side === "left";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={left ? "上一张" : "下一张"}
      className={`absolute top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/70 text-white transition hover:bg-slate-900 ${left ? "left-2" : "right-2"}`}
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
          d={left ? "M15 19l-7-7 7-7" : "M9 5l7 7-7 7"}
        />
      </svg>
    </button>
  );
}

export function ImageLightbox<T extends LogImageInfo>({
  images,
  activeIndex,
  onIndexChange,
  title,
  footerExtra,
}: LightboxProps<T>) {
  const [showOriginal, setShowOriginal] = useState(false);
  const active = activeIndex === null ? null : images[activeIndex] ?? null;

  // 外部点开另一张图时重置，避免新图直接加载大文件
  useEffect(() => setShowOriginal(false), [activeIndex]);

  const step = (delta: number) => {
    if (activeIndex === null || images.length === 0) return;
    setShowOriginal(false);
    onIndexChange((activeIndex + delta + images.length) % images.length);
  };

  return (
    <Dialog
      open={activeIndex !== null}
      onClose={() => onIndexChange(null)}
      size="lg"
      className="max-w-[min(94vw,1080px)]"
      bodyClassName="relative flex min-h-[220px] items-center justify-center bg-slate-950 p-2"
      title={active ? title(active, activeIndex ?? 0) : "查看图片"}
      footer={
        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:mr-auto">
            {active ? `${active.width}×${active.height}` : ""}
            {active?.size ? ` · 原图 ${formatBytes(active.size)}` : ""}
            {active?.mediumSize
              ? ` → 压缩 ${formatBytes(active.mediumSize)}`
              : ""}
            {active ? ` · 当前显示${showOriginal ? "原图" : "压缩图"}` : ""}
          </p>
          <div className="flex items-center justify-end gap-2">
            <DialogButton onClick={() => setShowOriginal((value) => !value)}>
              {showOriginal ? "看压缩图" : "查看原图"}
            </DialogButton>
            {active && footerExtra ? footerExtra(active) : null}
          </div>
        </DialogFooter>
      }
    >
      {active ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={`${active.id}-${showOriginal ? "original" : "medium"}`}
            src={imageUrl(active.id, showOriginal ? "original" : "medium")}
            alt={active.name ?? "日志图片"}
            decoding="async"
            className="max-h-[62vh] w-auto max-w-full object-contain"
          />
          {images.length > 1 ? (
            <>
              <NavButton side="left" onClick={() => step(-1)} />
              <NavButton side="right" onClick={() => step(1)} />
            </>
          ) : null}
        </>
      ) : null}
    </Dialog>
  );
}
