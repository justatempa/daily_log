/**
 * 从正文里提取行内 hashtag（#xxx）
 * 和 QuickTag 两级标签系统完全分离，只是正文里的蓝色高亮标记
 */

// # 前允许行首、空白或标点（中文日记常见「…，#运动」「（#工作）」）；
// 标签文字用 \p{Script=Han} 覆盖 CJK 扩展区汉字，避免生僻字被截断。
const HASHTAG_RE = /(^|[\s\p{P}　])#([\p{Script=Han}\w]+)/gu;

export type TextSegment = {
  text: string;
  isHashtag: boolean;
};

/** 提取正文中所有 hashtag 文字（不含 #），供统计等场景复用同一套规则。 */
export function extractHashtags(content: string): string[] {
  const tags: string[] = [];
  const re = new RegExp(HASHTAG_RE.source, HASHTAG_RE.flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(content)) !== null) {
    tags.push(match[2]);
  }
  return tags;
}

/**
 * 把正文拆成普通片段和 hashtag 片段
 * "今天 #工作 完成了" ->
 *   [{text:"今天 ",isHashtag:false},{text:"#工作",isHashtag:true},{text:" 完成了",isHashtag:false}]
 */
export function parseRichText(content: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  HASHTAG_RE.lastIndex = 0;
  while ((match = HASHTAG_RE.exec(content)) !== null) {
    // match[1] 是前面的空白/标点，match[2] 是 hashtag 文字（不含 #）
    const prefix = match[1] || "";
    const hashtagText = "#" + match[2];
    const start = match.index;
    const end = start + match[0].length;

    // hashtag 前面的普通文本（包含前缀字符）
    const before = content.slice(lastIndex, start + prefix.length);
    if (before) {
      segments.push({ text: before, isHashtag: false });
    }
    segments.push({ text: hashtagText, isHashtag: true });

    lastIndex = end;
  }

  // 剩余尾部
  if (lastIndex < content.length) {
    segments.push({ text: content.slice(lastIndex), isHashtag: false });
  }

  return segments;
}
