"use client";

import { useState } from "react";
import { ImageLightbox } from "@/components/image/ImageLightbox";
import { imageUrl, type LogImageInfo } from "@/utils/image";

/**
 * 日志里的图片墙 + 大图查看。
 * - 列表只加载缩略图（480px webp），省流量也省内存
 * - 点开默认看压缩图（长边 1600 webp），点「查看原图」才加载原始文件
 * - 隐私模式下禁止点开大图，否则 blur 只挡住缩略图、一点就能看清晰图
 */
export function LogImageGrid({
  images,
  privacyMode = false,
}: {
  images?: LogImageInfo[];
  privacyMode?: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (!images || images.length === 0) return null;

  const single = images.length === 1;
  // 兜底比例：避免尺寸缺失时单图区域塌成 0 高度
  const firstImage = images[0];
  const singleRatio =
    firstImage.width > 0 && firstImage.height > 0
      ? `${firstImage.width} / ${firstImage.height}`
      : "4 / 3";

  return (
    <>
      {single ? (
        <button
          type="button"
          onClick={() => {
            if (!privacyMode) setActiveIndex(0);
          }}
          disabled={privacyMode}
          className={`mt-2 block max-w-[160px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 transition hover:border-indigo-300 disabled:cursor-default dark:border-slate-700 dark:bg-slate-900 ${
            privacyMode ? "select-none blur-md" : ""
          }`}
          style={{ aspectRatio: singleRatio }}
          aria-label="查看图片"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl(images[0].id, "thumb")}
            alt={images[0].name ?? "日志图片"}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </button>
      ) : (
        <div
          className={`mt-2 grid max-w-[240px] grid-cols-3 gap-1.5 ${
            privacyMode ? "select-none blur-md" : ""
          }`}
        >
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              onClick={() => {
                if (!privacyMode) setActiveIndex(index);
              }}
              disabled={privacyMode}
              aria-label={`查看第 ${index + 1} 张图片`}
              className="relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100 transition hover:border-indigo-300 disabled:cursor-default dark:border-slate-700 dark:bg-slate-900"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl(image.id, "thumb")}
                alt={image.name ?? `日志图片 ${index + 1}`}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {!privacyMode && (
        <ImageLightbox
          images={images}
          activeIndex={activeIndex}
          onIndexChange={setActiveIndex}
          title={(active, index) =>
            images.length > 1
              ? `图片 ${index + 1} / ${images.length}`
              : active.name ?? "查看图片"
          }
        />
      )}
    </>
  );
}
