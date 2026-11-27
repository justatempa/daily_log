/**
 * 搜索关键字高亮工具
 *
 * 只做「文本切分」，不关心渲染：把一段文字按关键字切成
 * [{text:"今天",match:false},{text:"跑步",match:true}] 这样的片段，
 * 交给调用方决定高亮样式（搜索结果里是黄底）。
 *
 * 服务端 search 用的是 `contains`（区分大小写的精确子串），
 * 这里故意放宽成不区分大小写，避免「搜 Java 结果里 java 没高亮」的割裂感。
 */

export type HighlightPart = {
  text: string;
  match: boolean;
};

/** 把 text 按 keyword 切分；keyword 为空或没命中时返回整段普通文本 */
export function splitByKeyword(
  text: string,
  keyword?: string | null,
): HighlightPart[] {
  if (!text) return [];
  const kw = (keyword ?? "").trim();
  if (!kw) return [{ text, match: false }];

  const lowerText = text.toLowerCase();
  const lowerKw = kw.toLowerCase();
  const parts: HighlightPart[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const hit = lowerText.indexOf(lowerKw, cursor);
    if (hit === -1) break;
    if (hit > cursor) {
      parts.push({ text: text.slice(cursor, hit), match: false });
    }
    parts.push({ text: text.slice(hit, hit + kw.length), match: true });
    cursor = hit + kw.length;
  }

  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor), match: false });
  }

  // 一个都没命中就别拆，省一次数组分配
  return parts.length > 0 ? parts : [{ text, match: false }];
}
