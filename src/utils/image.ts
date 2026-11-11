/** 图片规格：缩略图（列表）/ 压缩图（预览）/ 原图（点「查看原图」才加载） */
export type ImageVariant = "thumb" | "medium" | "original";

/** 图片限制的唯一来源：前端选图、上传接口、tRPC 校验、存储层都从这里取值 */

/** 一条日志最多带的图片数（九宫格） */
export const MAX_IMAGES_PER_LOG = 9;
/** 单张原图上限（手机原图通常 2–8MB，留足余量） */
export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
/** 上传请求体上限：客户端一次只传一张图，另留 1MB 表单开销 */
export const MAX_UPLOAD_REQUEST_BYTES = IMAGE_MAX_BYTES + 1024 * 1024;

/** Content-Length 缺失、非法或超限一律拒绝，避免无长度的分块请求把内存撑爆 */
export function isValidUploadRequestSize(contentLength: string | null): boolean {
  if (contentLength === null) return false;
  const bytes = Number(contentLength);
  return Number.isFinite(bytes) && bytes > 0 && bytes <= MAX_UPLOAD_REQUEST_BYTES;
}
/** 文件选择框的 accept（服务端还会按真实格式再校验一次） */
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/avif";

/**
 * 从客户端传来的图片 id 中挑出可挂到目标日志上的：
 * 必须出现在 images（调用方已按 userId 过滤）里、且未归属其它日志；去重后最多 9 张。
 * 抽成纯函数是为了能直接测试归属校验，不让「挂到别人日志上」悄悄回归。
 */
export function pickAttachableIds(
  images: Array<{ id: string; logId: string | null }>,
  ids: string[],
  logId: string,
): string[] {
  const allowed = new Set(
    images
      .filter((image) => image.logId === null || image.logId === logId)
      .map((image) => image.id),
  );
  return Array.from(new Set(ids))
    .filter((id) => Boolean(id) && allowed.has(id))
    .slice(0, MAX_IMAGES_PER_LOG);
}

/** 图片访问地址：统一走鉴权接口，按变体区分大小 */
export function imageUrl(id: string, variant: ImageVariant = "thumb"): string {
  return `/api/images/${encodeURIComponent(id)}/${variant}`;
}

/** 前端展示用的图片信息（列表/时间轴只需要这些） */
export type LogImageInfo = {
  id: string;
  width: number;
  height: number;
  name?: string;
  /** 原图字节数 */
  size?: number;
  /** 压缩图字节数 */
  mediumSize?: number;
};

/** 相册里的一张图：额外带上它所属日志的信息，便于跳回那天/那条 */
export type GalleryImage = LogImageInfo & {
  logId: string;
  logDate: Date | null;
  /** 所属日志正文的摘要，仅有标签时为空 */
  logTitle: string;
};

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
