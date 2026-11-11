import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { imagesRoot, resolveStoredPath, uploadRoot } from "@/server/image/paths";
import {
  IMAGE_MAX_BYTES,
  MAX_IMAGES_PER_LOG,
  MAX_UPLOAD_REQUEST_BYTES,
  formatBytes,
  imageUrl,
  isValidUploadRequestSize,
  pickAttachableIds,
} from "@/utils/image";
import {
  addDaysToDayString,
  isValidDayString,
  parseDayString,
  toLocalDayString,
} from "@/utils/datetime";

/** 零依赖测试：只加载纯逻辑模块，不连数据库、不需要 sharp 处理图片 */

test("图片路径不能跳出上传根目录", () => {
  const root = uploadRoot();
  assert.equal(imagesRoot(), path.join(root, "images"));
  assert.equal(
    resolveStoredPath("images/2026/11/a-thumb.webp"),
    path.join(root, "images", "2026", "11", "a-thumb.webp"),
  );
  for (const bad of [
    "../secret.txt",
    "images/../../secret.txt",
    "..",
    "/etc/passwd",
  ]) {
    assert.throws(
      () => resolveStoredPath(bad),
      /非法的图片路径/,
      `应拒绝：${bad}`,
    );
  }
});

test("上传请求大小：缺失、非法、超限一律拒绝", () => {
  assert.equal(isValidUploadRequestSize(null), false);
  assert.equal(isValidUploadRequestSize(""), false);
  assert.equal(isValidUploadRequestSize("abc"), false);
  assert.equal(isValidUploadRequestSize("0"), false);
  assert.equal(
    isValidUploadRequestSize(String(MAX_UPLOAD_REQUEST_BYTES + 1)),
    false,
  );
  assert.equal(isValidUploadRequestSize(String(IMAGE_MAX_BYTES)), true);
  assert.equal(MAX_UPLOAD_REQUEST_BYTES, IMAGE_MAX_BYTES + 1024 * 1024);
});

test("图片归属：不挂别人的日志、去重、不超过九张", () => {
  const images = [
    { id: "a", logId: null },
    { id: "b", logId: "other-log" },
    { id: "c", logId: "my-log" },
  ];
  assert.deepEqual(
    pickAttachableIds(images, ["a", "b", "c", "missing", "a"], "my-log"),
    ["a", "c"],
  );

  const many = Array.from({ length: MAX_IMAGES_PER_LOG + 3 }, (_, i) => ({
    id: `i${i}`,
    logId: null,
  }));
  assert.equal(
    pickAttachableIds(
      many,
      many.map((image) => image.id),
      "my-log",
    ).length,
    MAX_IMAGES_PER_LOG,
  );
});

test("日期与展示工具的边界", () => {
  assert.deepEqual(parseDayString("2026-02-28"), {
    year: 2026,
    month: 2,
    day: 28,
  });
  assert.equal(parseDayString("2026-02-30"), null);
  assert.equal(isValidDayString("2026-13-01"), false);
  assert.equal(addDaysToDayString("2026-12-31", 1), "2027-01-01");
  assert.equal(toLocalDayString(new Date(2026, 10, 11)), "2026-11-11");

  assert.equal(imageUrl("a/b"), "/api/images/a%2Fb/thumb");
  assert.equal(imageUrl("id-1", "original"), "/api/images/id-1/original");
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(2 * 1024 * 1024), "2.0 MB");
});
