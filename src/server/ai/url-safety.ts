/**
 * AI 提供商接口地址的安全校验。
 *
 * baseUrl 完全由用户填写，服务端会带着 Authorization: Bearer <apiKey> 向它 POST，
 * 因此必须阻止：明文 http、回环/内网/保留地址、凭据嵌入（防止 SSRF 与 Key 外带）。
 * 注意：这里只能拦截字面量地址；域名解析到内网 IP 的情况需要额外的 DNS 校验，
 * 部署在可信网络时可再叠加 dns.lookup 检查。
 */

const PRIVATE_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
];

function isPrivateIpv4(host: string): boolean {
  const parts = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!parts) return false;
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) || // 云元数据服务
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 100 && b >= 64 && b <= 127) // CGNAT
  );
}

function isPrivateIpv6(host: string): boolean {
  // 只放行全球单播 2000::/3；回环、链路本地、唯一本地、IPv4 映射等一律拒绝。
  return host.includes(":") && !/^2[0-9a-f]{3}:/i.test(host);
}

/** 返回问题描述；返回 null 表示地址可用。 */
export function baseUrlIssue(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "接口地址格式不正确";
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return "接口地址需以 http:// 或 https:// 开头";
  }
  if (url.protocol === "http:" && process.env.AI_ALLOW_HTTP_BASEURL !== "true") {
    return "为避免明文传输 API Key，请使用 https（自建 http 服务可设置 AI_ALLOW_HTTP_BASEURL=true）";
  }
  if (url.username || url.password) {
    return "接口地址不得包含用户名或密码";
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return "接口地址不能指向本机或内网域名";
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) {
    return "接口地址不能指向回环、内网或保留 IP";
  }

  return null;
}
