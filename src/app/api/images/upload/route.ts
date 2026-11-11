import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/server/auth";
import {
  ImageError,
  cleanupOrphanImages,
  saveLogImage,
} from "@/server/image/storage";
import {
  IMAGE_MAX_BYTES,
  isValidUploadRequestSize,
} from "@/utils/image";

/** sharp 需要 Node runtime；上传是动态请求，不做静态优化 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/**
 * 上传一张图片：立即处理成「原图 + 压缩图 + 缩略图」三份落盘，返回图片 id。
 * 客户端（useImageAttachments）一次只传一张，此时图片还没有归属日志（logId 为空），
 * 由 log.add 的 imageIds 字段关联。
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return fail("请先登录", 401);
  }

  // formData() 会把整个请求体读进内存，先按 Content-Length 挡一道；
  // 缺失或非法（分块请求）一律拒绝，避免超大请求撑爆进程
  if (!isValidUploadRequestSize(request.headers.get("content-length"))) {
    return fail("图片太大或请求无效，请压缩后再上传", 413);
  }

  const form = await request.formData().catch(() => null);
  if (!form) {
    return fail("上传数据解析失败，请重试", 400);
  }
  const value = form.get("file");
  if (!(value instanceof File)) {
    return fail("没有收到图片文件", 400);
  }
  const file = value;
  if (file.size === 0) {
    return fail(`「${file.name}」是空文件`, 400);
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return fail(
      `「${file.name}」超过 ${Math.round(IMAGE_MAX_BYTES / 1024 / 1024)}MB，请先压缩`,
      413,
    );
  }

  let image;
  try {
    image = await saveLogImage({
      userId: session.user.id,
      buffer: Buffer.from(await file.arrayBuffer()),
      filename: file.name,
    });
  } catch (error) {
    if (error instanceof ImageError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.code === "TOO_LARGE" ? 413 : 400 },
      );
    }
    console.error("[image-upload] failed", error);
    return fail("图片保存失败，请稍后重试", 500);
  }

  // 顺手回收「选了图但一直没发日志」的孤儿图片（内部有每小时一次的节流）
  void cleanupOrphanImages().catch((error) => {
    console.error("[image-upload] orphan cleanup failed", error);
  });

  return NextResponse.json({
    ok: true,
    images: [
      {
        id: image.id,
        name: image.name,
        width: image.width,
        height: image.height,
        size: image.size,
        mediumSize: image.mediumSize,
        mime: image.mime,
      },
    ],
  });
}
