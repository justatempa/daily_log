import path from "node:path";

/**
 * 图片落盘路径的纯逻辑，单独放一个文件：
 * 不依赖数据库 / sharp，安全校验可以直接用 node:test 覆盖。
 */

/** 上传根目录（绝对路径） */
export function uploadRoot(): string {
  return path.resolve(process.env.UPLOAD_DIR ?? "uploads");
}

/** 图片目录（绝对路径） */
export function imagesRoot(): string {
  return path.join(uploadRoot(), "images");
}

/**
 * 把库里存的相对路径（images/2026/11/xxx-thumb.webp）还原成绝对路径。
 * 强制校验不能跳出上传根目录，避免任何形式的路径穿越。
 */
export function resolveStoredPath(relativePath: string): string {
  const root = uploadRoot();
  const full = path.resolve(root, relativePath);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error(`非法的图片路径：${relativePath}`);
  }
  return full;
}
