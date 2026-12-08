import type { Rule, RuleMatch } from "../types";

/** Parse an IPv4/IPv6 literal into bytes; ports, schemes and CIDR are rejected. */
function parseIp(value: string): Uint8Array | null {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    const bytes = value.split(".").map(Number);
    return bytes.every((b) => b <= 255) ? new Uint8Array(bytes) : null;
  }
  if (!value.includes(":") || !/^[0-9a-f:.]+$/i.test(value)) return null;

  let text = value;
  const mapped = text.match(/^(?:::ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) {
    const v4 = parseIp(mapped[1]);
    if (!v4) return null;
    return new Uint8Array([...Array(10).fill(0), 0xff, 0xff, ...v4]);
  }
  // An IPv4 tail occupies the final two IPv6 groups.
  const tail = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (tail) {
    const v4 = parseIp(tail[1]);
    if (!v4) return null;
    text = `${text.slice(0, -tail[1].length)}${(v4[0] << 8) | v4[1]}:${(v4[2] << 8) | v4[3]}`;
  }
  const parts = text.split("::");
  if (parts.length > 2) return null;
  const parseGroups = (s: string) => {
    if (!s) return [];
    const groups = s.split(":");
    if (groups.length > 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
    return groups.map((g) => parseInt(g, 16));
  };
  const head = parseGroups(parts[0]);
  const tailGroups = parts.length === 2 ? parseGroups(parts[1]) : [];
  if (!head || !tailGroups) return null;
  const missing = 8 - head.length - tailGroups.length;
  if (missing < 0 || (parts.length === 1 && missing !== 0) || (parts.length === 2 && missing < 1)) return null;
  const groups = [...head, ...Array(missing).fill(0), ...tailGroups];
  return new Uint8Array(groups.flatMap((g) => [g >> 8, g & 0xff]));
}

function parseCidr(value: string): { bytes: Uint8Array; prefix: number } | null {
  const parts = value.split("/");
  if (parts.length !== 2 || !/^\d+$/.test(parts[1])) return null;
  const bytes = parseIp(parts[0]);
  const prefix = Number(parts[1]);
  if (!bytes || prefix < 0 || prefix > bytes.length * 8) return null;
  return { bytes, prefix };
}

function samePrefix(a: Uint8Array, b: Uint8Array, prefix: number): boolean {
  const whole = Math.floor(prefix / 8);
  if (!a.slice(0, whole).every((byte, i) => byte === b[i])) return false;
  const rest = prefix % 8;
  return rest === 0 || (a[whole] & (0xff << (8 - rest))) === (b[whole] & (0xff << (8 - rest)));
}

export function normalizeRuleInput(raw: string): { kind: "domain" | "ip"; value: string } {
  const value = raw.trim();
  if (!value) throw new Error("请输入域名或 IP 地址");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new Error("域名格式不正确（仅支持域名，不含协议、路径、通配符或端口）");
  }
  if (/^\[.*\]$/.test(value)) {
    const inner = parseIp(value.slice(1, -1));
    if (!inner) throw new Error("IPv6 地址格式不正确");
    return { kind: "ip", value: value.slice(1, -1) };
  }
  if (value.includes(":") || /^\d{1,3}(?:\.\d{1,3}){0,3}$/.test(value)) {
    if (!parseIp(value)) throw new Error("IP 地址格式不正确（不支持端口）");
    return { kind: "ip", value };
  }
  const domain = value.replace(/\.$/, "").toLowerCase();
  if (
    domain.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(domain)
  ) {
    throw new Error("域名格式不正确（仅支持域名，不含协议、路径、通配符或端口）");
  }
  return { kind: "domain", value: domain };
}

/** Simulation only: private/loopback/link-local/ULA addresses represent CN. */
function simulatedCn(bytes: Uint8Array): boolean {
  if (bytes.length === 4) {
    return [10, 127, 169].includes(bytes[0]) && (bytes[0] !== 169 || bytes[1] === 254) ||
      (bytes[0] === 172 && bytes[1] >= 16 && bytes[1] <= 31) ||
      (bytes[0] === 192 && bytes[1] === 168) || (bytes[0] === 100 && bytes[1] >= 64 && bytes[1] <= 127);
  }
  return (bytes[0] & 0xfe) === 0xfc ||
    bytes.every((b, i) => b === (i === 15 ? 1 : 0)) ||
    (bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff);
}

/** First-match-wins simulation of the rule types supported by this view. */
export function explainRule(raw: string, rules: Rule[]): RuleMatch {
  const input = normalizeRuleInput(raw);
  for (const rule of rules) {
    let matched = false;
    let reason = "";
    if (input.kind === "domain") {
      const suffix = rule.payload.toLowerCase().replace(/\.$/, "");
      if (rule.type === "DomainSuffix" && (input.value === suffix || input.value.endsWith(`.${suffix}`))) {
        matched = true;
        reason = "域名与后缀相同，或以 . + 后缀结尾";
      } else if (rule.type === "DomainKeyword" && rule.payload && input.value.includes(rule.payload.toLowerCase())) {
        matched = true;
        reason = "域名包含关键词";
      }
    } else {
      const ip = parseIp(input.value)!;
      const cidr = rule.type === "IP-CIDR" ? parseCidr(rule.payload) : null;
      if (cidr && cidr.bytes.length === ip.length && samePrefix(ip, cidr.bytes, cidr.prefix)) {
        matched = true;
        reason = "IP 位于 CIDR 网段内";
      } else if (rule.type === "GeoIP" && rule.payload.toUpperCase() === "CN" && simulatedCn(ip)) {
        matched = true;
        reason = "按模拟规则将回环、私网、链路本地或 IPv6 ULA 地址视为 CN";
      }
    }
    if (!matched && rule.type === "Match") {
      matched = true;
      reason = "前面的规则均未命中，兜底规则匹配所有流量";
    }
    if (matched) return { input: input.value, kind: input.kind, rule, policy: rule.proxy, reason };
  }
  return { input: input.value, kind: input.kind, rule: null, policy: "REJECT", reason: "没有命中规则，也未配置 Match 兜底（模拟为 REJECT）" };
}
