import type {
  ClashStatus,
  ProxyType,
  Connection,
  LogEntry,
  ProxyGroup,
  ProxyNode,
  Rule,
  TrafficSample,
  Profile,
  TestResult,
} from "../types";

/**
 * Mock data engine. Every exported function is async and shaped like a
 * Tauri `invoke("cmd")` call, so a real backend can replace the body
 * one command at a time without touching the views.
 */

const rnd = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

export const LIMITS = {
  maxProfiles: 50,
  maxNodesPerProfile: 1000,
  maxClipboardBytes: 1024 * 1024,
  maxLinkLength: 8192,
  maxUrlBytes: 16 * 1024,
} as const;

const REGIONS: Array<[string, string, ProxyNode["type"]]> = [
  ["香港", "hk-01.leafnode.net", "Shadowsocks"],
  ["香港", "hk-02.leafnode.net", "Shadowsocks"],
  ["台湾", "tw-01.leafnode.net", "Hysteria2"],
  ["日本", "jp-01.leafnode.net", "Vmess"],
  ["日本", "jp-02.leafnode.net", "Vless"],
  ["新加坡", "sg-01.leafnode.net", "Trojan"],
  ["新加坡", "sg-02.leafnode.net", "Hysteria2"],
  ["美国", "us-01.leafnode.net", "Trojan"],
  ["美国", "us-02.leafnode.net", "Tuic"],
  ["韩国", "kr-01.leafnode.net", "Vmess"],
  ["英国", "uk-01.leafnode.net", "Trojan"],
  ["德国", "de-01.leafnode.net", "Vless"],
];

function makeNodes(prefix: string, count: number): ProxyNode[] {
  return Array.from({ length: count }, (_, i) => {
    const [region, server, type] = REGIONS[(i + count) % REGIONS.length];
    const delay = Math.random() < 0.92 ? Math.round(rnd(35, 420)) : null;
    return {
      id: `${prefix}-${i}`,
      name: `${region} ${String(i + 1).padStart(2, "0")} · ${type}`,
      type,
      server: `${server}:${Math.round(rnd(1000, 65535))}`,
      delay,
      alive: delay !== null,
      history: Array.from({ length: 20 }, () =>
        delay ? Math.round(delay * rnd(0.8, 1.25)) : 0,
      ),
    };
  });
}

/** Region prefix of a node name, e.g. "香港 01 · Trojan" → "香港". */
export function regionOf(nodeName: string): string {
  return nodeName.split(" ")[0] ?? nodeName;
}

/**
 * Build the policy groups shown on the proxies page from a node pool.
 * Mirrors what a real profile's policy-group section does: a manual
 * selector, a url-test auto group, a fallback group, and one per-region
 * selector so the regional failover monitor has something to target.
 */
export function makeGroups(nodes?: ProxyNode[]): ProxyGroup[] {
  const pool = nodes ?? makeNodes("main", 14);
  if (pool.length === 0) return [];
  const best = pool.filter((n) => n.alive).sort((a, b) => a.delay! - b.delay!)[0];

  const byRegion = new Map<string, ProxyNode[]>();
  for (const n of pool) {
    const region = regionOf(n.name);
    const regionNodes = byRegion.get(region);
    if (regionNodes) regionNodes.push(n);
    else byRegion.set(region, [n]);
  }
  const regionGroups: ProxyGroup[] = [...byRegion.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 4)
    .map(([region, regionNodes], i) => ({
      id: `g-region-${i}`,
      name: `🌐 ${region}`,
      type: "Selector" as const,
      now: best && regionNodes.includes(best) ? best.name : regionNodes[0].name,
      nodes: regionNodes,
    }));

  return [
    { id: "g-main", name: "🚀 节点选择", type: "Selector", now: best?.name ?? pool[0].name, nodes: pool },
    { id: "g-auto", name: "⚡ 自动选择", type: "URLTest", now: best?.name ?? pool[0].name, nodes: pool },
    { id: "g-fb", name: "🛑 故障转移", type: "Fallback", now: pool[0].name, nodes: pool.slice(0, 8) },
    ...regionGroups,
    { id: "g-final", name: "🐟 漏网之鱼", type: "Selector", now: pool[0].name, nodes: pool.slice(0, 6) },
  ];
}

const HOSTS = [
  "www.netflix.com", "api.openai.com", "www.youtube.com", "chat.z.ai",
  "github.com", "registry.npmjs.org", "fonts.gstatic.com", "www.bilibili.com",
  "claude.ai", "api.telegram.org", "store.steampowered.com", "cdn.jsdelivr.net",
  "www.google.com", "discord.com", "x.com", "object-storage.example.net",
];

const RULE_SAMPLES: Array<[string, string, string]> = [
  ["DomainSuffix", "openai.com", "🤖 AI 服务"],
  ["DomainSuffix", "netflix.com", "📺 流媒体"],
  ["DomainKeyword", "youtube", "📺 流媒体"],
  ["IP-CIDR", "91.108.4.0/22", "🚀 节点选择"],
  ["DomainSuffix", "bilibili.com", "DIRECT"],
  ["GeoIP", "CN", "DIRECT"],
  ["DomainSuffix", "telegram.org", "🚀 节点选择"],
  ["DomainSuffix", "steamcontent.com", "DIRECT"],
  ["Match", "", "🐟 漏网之鱼"],
];

export function makeRules(): Rule[] {
  return RULE_SAMPLES.map(([type, payload, proxy], i) => ({
    id: `r-${i}`,
    type,
    payload,
    proxy,
    size: i === RULE_SAMPLES.length - 1 ? 3 : Math.round(rnd(1, 99)),
  }));
}

let connSeq = 0;
const connStore = new Map<string, Connection>();
let archivedUp = 0;
let archivedDown = 0;

function dropConnection(id: string): boolean {
  const connection = connStore.get(id);
  if (!connection) return false;
  archivedUp += connection.up;
  archivedDown += connection.down;
  return connStore.delete(id);
}

function clearActiveConnections(): void {
  for (const id of connStore.keys()) dropConnection(id);
}

function newConnection(): Connection {
  const host = pick(HOSTS);
  connSeq += 1;
  return {
    id: `c-${connSeq}`,
    host,
    destinationIP: `${Math.floor(rnd(1, 223))}.${Math.floor(rnd(0, 256))}.${Math.floor(rnd(0, 256))}.${Math.floor(rnd(1, 255))}`,
    destinationPort: Math.floor(rnd(1, 65536)),
    process: pick(["chrome.exe", "msedge.exe", "Code.exe", "clash-neo.exe", "System"]),
    rule: `DomainSuffix ${host.split(".").slice(-2).join(".")}`,
    chain: pick(["🚀 节点选择 | 香港 01", "🚀 节点选择 | 美国 02", "DIRECT", "📺 流媒体 | 日本 01"]),
    network: Math.random() < 0.8 ? "tcp" : "udp",
    up: Math.round(rnd(2e4, 3e6)),
    down: Math.round(rnd(2e4, 8e7)),
    startAt: Date.now() - Math.round(rnd(3, 600)) * 1000,
  };
}

/**
 * Mutable load profile: the stress toggle raises the target so the
 * virtualized connections page can be validated at metacubexd#1277 scale
 * (3000+ rows) without touching any view code.
 */
export const loadProfile = { targetConnections: 9 };

/**
 * Stable-identity snapshot: connections persist between ticks with their
 * ids intact and only their byte counters advance. Unstable keys re-mount
 * rows every update (the flicker defect), while recomputing totals from a
 * different snapshot than the table (the sing-box#565 stats-mismatch
 * defect) is avoided by deriving everything from this one store.
 */
export async function fetchConnections(): Promise<Connection[]> {
  if (!runtimeStatus.running) return [];
  const target = loadProfile.targetConnections;

  while (connStore.size < target) {
    const c = newConnection();
    connStore.set(c.id, c);
  }
  if (connStore.size > target) {
    let excess = connStore.size - target;
    for (const key of connStore.keys()) {
      dropConnection(key);
      if (--excess <= 0) break;
    }
  }
  // small organic churn: occasionally close one and open one
  if (connStore.size > 2 && Math.random() < 0.2) {
    const keys = [...connStore.keys()];
    dropConnection(keys[Math.floor(Math.random() * keys.length)]);
    const c = newConnection();
    connStore.set(c.id, c);
  }

  for (const [id, c] of connStore) {
    connStore.set(id, {
      ...c,
      up: Math.round(c.up * rnd(1.0, 1.004)),
      down: Math.round(c.down * rnd(1.0001, 1.008)),
      startAt: c.startAt || Date.now(),
    });
  }
  return [...connStore.values()];
}

export async function fetchConnectionTotals(): Promise<{
  conns: number;
  up: number;
  down: number;
}> {
  await fetchConnections();
  let up = archivedUp;
  let down = archivedDown;
  for (const c of connStore.values()) {
    up += c.up;
    down += c.down;
  }
  return { conns: connStore.size, up, down };
}

export async function closeConnections(ids?: string[]): Promise<number> {
  const closed = ids?.length ? ids : [...connStore.keys()];
  let count = 0;
  for (const id of closed) {
    if (dropConnection(id)) count += 1;
  }
  return count;
}

let logSeq = 0;
const operationLogs: LogEntry[] = [];

function nextLogId(): string {
  logSeq += 1;
  return `l-${logSeq}`;
}

export function pushOperationLog(
  payload: string,
  level: LogEntry["level"] = "info",
): void {
  operationLogs.unshift({
    id: nextLogId(),
    time: new Date().toTimeString().slice(0, 8),
    level,
    source: "operation",
    payload,
  });
  if (operationLogs.length > 512) operationLogs.length = 512;
}

export async function fetchLogs(): Promise<LogEntry[]> {
  const templates: Array<[LogEntry["level"], string]> = [
    ["info", "start initial provider success"],
    ["info", "DNS: resolve example.net via doh.pub success"],
    ["debug", "[TCP] match DomainSuffix using 🚀 节点选择[香港 01]"],
    ["info", "Health check: 香港 01 → 88ms"],
    ["warning", "connect error: 日本 02 timeout after 5000ms"],
    ["debug", "[UDP] match GeoIP(CN) using DIRECT"],
    ["error", "proxy loopback detected, connection rejected"],
    ["info", "restored provider meta-rules-dat: 127 rules"],
  ];
  return Array.from({ length: 18 }, () => {
    const [level, payload] = pick(templates);
    return {
      id: nextLogId(),
      time: new Date().toTimeString().slice(0, 8),
      level,
      source: "core",
      payload,
    };
  });
}

export function getOperationLogs(): LogEntry[] {
  return [...operationLogs];
}

export function clearOperationLogs(): void {
  operationLogs.length = 0;
}

export function makeTrafficHistory(n = 60): TrafficSample[] {
  return Array.from({ length: n }, () => ({
    up: Math.round(rnd(2e3, 3e5)),
    down: Math.round(rnd(5e4, 2.5e6)),
  }));
}

export function nextTraffic(prev: TrafficSample): TrafficSample {
  const trend = rnd(-0.3, 0.45);
  return {
    up: Math.max(500, Math.round(prev.up * (1 + trend * 0.4) + rnd(-2e4, 4e4))),
    down: Math.max(2e4, Math.round(prev.down * (1 + trend * 0.25) + rnd(-1.5e5, 3e5))),
  };
}

let runtimeStatus: ClashStatus = {
  running: true,
  mode: "rule",
  tunEnabled: false,
  systemProxy: true,
  version: `${__APP_VERSION__}-neo`,
  coreVersion: "mihomo 1.19.13",
};
let systemProxyPreference = true;

export async function fetchStatus(): Promise<ClashStatus> {
  return { ...runtimeStatus };
}

export async function setMode(mode: ClashStatus["mode"]): Promise<ClashStatus> {
  runtimeStatus = { ...runtimeStatus, mode };
  pushOperationLog(`切换代理模式：${mode}`);
  return { ...runtimeStatus };
}

export async function setCoreRunning(running: boolean): Promise<ClashStatus> {
  if (running && !getActiveProfile()) {
    throw new Error("没有可用订阅，请先导入并启用配置");
  }
  if (!running) clearActiveConnections();
  runtimeStatus = { ...runtimeStatus, running, systemProxy: running && systemProxyPreference };
  pushOperationLog(running ? "启动模拟内核" : "停止模拟内核");
  return { ...runtimeStatus };
}

export async function setSystemProxy(enabled: boolean): Promise<ClashStatus> {
  systemProxyPreference = enabled;
  runtimeStatus = { ...runtimeStatus, systemProxy: enabled };
  pushOperationLog(`${enabled ? "开启" : "关闭"}模拟系统代理`);
  return { ...runtimeStatus };
}

export async function testNode(node: ProxyNode): Promise<TestResult> {
  await new Promise((resolve) => setTimeout(resolve, 350 + Math.random() * 450));
  const delay = Math.random() < 0.12 ? null : Math.round(rnd(25, 480));
  return {
    nodeId: node.id,
    nodeName: node.name,
    delay,
    testedAt: Date.now(),
  };
}

export async function testNodes(nodes: ProxyNode[]): Promise<TestResult[]> {
  const results: TestResult[] = [];
  for (const node of nodes) results.push(await testNode(node));
  return results;
}

export function fmtBytes(n: number): string {
  // Dashboards have shipped NaN/garbage for overflowing byte counters
  // (totals only ever grow; a float loses integer precision past 2^53).
  if (!Number.isFinite(n)) return "—";
  if (n > Number.MAX_SAFE_INTEGER) return "大量数据";
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < units.length - 1);
  return `${v.toFixed(1)} ${units[i]}`;
}

export function fmtSpeed(n: number): string {
  return `${fmtBytes(n)}/s`;
}

/* ------------------------------------------------------------------ */
/* Subscriptions (Profiles)                                            */
/* ------------------------------------------------------------------ */


export const PROFILE_ACTIVATED = "cvr-glass:profile-activated";
export const PROFILE_LIST_CHANGED = "cvr-glass:profile-list-changed";

const GB = 1024 ** 3;

let profileSeq = 0;
let profiles: Profile[] = [];
let activeProfileId: string | null = null;
let importInFlight = false;

const schemeType: Record<string, ProxyType> = {
  ss: "Shadowsocks",
  ssr: "Shadowsocks",
  vmess: "Vmess",
  vless: "Vless",
  trojan: "Trojan",
  hysteria: "Hysteria2",
  hysteria2: "Hysteria2",
  tuic: "Tuic",
};

function generateProfileNodes(seed: string, count: number): ProxyNode[] {
  // seed only varies the mix so re-importing feels deterministic
  const offset = [...seed].reduce((a, c) => a + c.charCodeAt(0), 0);
  return Array.from({ length: count }, (_, i) => {
    const [region, server, type] = REGIONS[(i * 3 + offset) % REGIONS.length];
    const delay = Math.random() < 0.94 ? Math.round(rnd(40, 460)) : null;
    return {
      id: `p${profileSeq}-n${i}`,
      name: `${region} ${String(i + 1).padStart(2, "0")} · ${type}`,
      type,
      server: `${server}:${Math.round(rnd(1000, 65535))}`,
      delay,
      alive: delay !== null,
      history: Array.from({ length: 20 }, () =>
        delay ? Math.round(delay * rnd(0.85, 1.2)) : 0,
      ),
    };
  });
}

function makeProfile(
  name: string,
  source: Profile["source"],
  url: string | undefined,
  nodeCount: number,
): Profile {
  profileSeq += 1;
  return {
    id: `profile-${profileSeq}`,
    name,
    source,
    url,
    nodeCount,
    // convention from the subscription-userinfo response header that all
    // clash clients display: upload / download / total
    upload: Math.round(rnd(1, 20) * GB),
    download: Math.round(rnd(5, 70) * GB),
    total: pick([100, 200, 300, 500, 1024]) * GB,
    expire: Math.random() < 0.25 ? null : Math.floor(Date.now() / 1000 + rnd(5, 180) * 86400),
    trafficUpdatedAt: Date.now(),
    updatedAt: Date.now(),
    nodes: generateProfileNodes(name + profileSeq, nodeCount),
  };
}

// one demo subscription so the app is never empty on first run
{
  const demo = makeProfile("演示机场 · GlassNet", "demo", undefined, 16);
  profiles.push(demo);
  activeProfileId = demo.id;
}

export function getProfiles(): Profile[] {
  return profiles;
}

export function getActiveProfile(): Profile | null {
  return profiles.find((p) => p.id === activeProfileId) ?? null;
}

export function activeGroups(): ProxyGroup[] {
  return makeGroups(getActiveProfile()?.nodes ?? []);
}

export type ImportInput =
  | { kind: "url"; url: string }
  | { kind: "links"; text: string }
  | { kind: "demo" };

export interface ImportOptions {
  allowPrivate?: boolean;
}

function parseIpBytes(host: string): Uint8Array | null {
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const bytes = ipv4.slice(1).map(Number);
    return bytes.every((byte) => byte <= 255) ? new Uint8Array(bytes) : null;
  }
  if (!host.includes(":") || !/^[0-9a-f:.]+$/i.test(host)) return null;

  let text = host;
  const mapped = text.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) {
    const v4 = parseIpBytes(mapped[1]);
    return v4 ? new Uint8Array([...Array(10).fill(0), 0xff, 0xff, ...v4]) : null;
  }
  const tail = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (tail) {
    const v4 = parseIpBytes(tail[1]);
    if (!v4) return null;
    text = `${text.slice(0, -tail[1].length)}${(v4[0] << 8) | v4[1]}:${(v4[2] << 8) | v4[3]}`;
  }
  const parts = text.split("::");
  if (parts.length > 2) return null;
  const parseGroups = (value: string) => {
    if (!value) return [];
    const groups = value.split(":");
    if (groups.length > 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) return null;
    return groups.map((group) => parseInt(group, 16));
  };
  const head = parseGroups(parts[0]);
  const tailGroups = parts.length === 2 ? parseGroups(parts[1]) : [];
  if (!head || !tailGroups) return null;
  const missing = 8 - head.length - tailGroups.length;
  if (missing < 0 || (parts.length === 1 && missing !== 0) || (parts.length === 2 && missing < 1)) return null;
  return new Uint8Array([...head, ...Array(missing).fill(0), ...tailGroups].flatMap((group) => [group >> 8, group & 0xff]));
}

function isPrivateIp(bytes: Uint8Array): boolean {
  if (bytes.length === 4) {
    const [a, b] = bytes;
    return a === 0 || a === 10 || a === 127 || a === 100 && b >= 64 && b <= 127 ||
      a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 ||
      a === 192 && b === 0 || a === 192 && b === 2 || a === 192 && b === 168 ||
      a === 198 && (b === 18 || b === 19) || a === 198 && b === 51 || a === 203 && b === 0 || a >= 224;
  }
  const mapped = bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  if (mapped) return isPrivateIp(bytes.slice(12));
  if ((bytes[0] & 0xe0) !== 0x20) return true;
  const special2001 = bytes[0] === 0x20 && bytes[1] === 0x01 &&
    ((bytes[2] === 0x00 && bytes[3] === 0x00) ||
      (bytes[2] === 0x0d && bytes[3] === 0xb8) ||
      (bytes[2] === 0x00 && bytes[3] === 0x02) ||
      (bytes[2] === 0x00 && (bytes[3] & 0xf0) === 0x10) ||
      (bytes[2] === 0x00 && (bytes[3] & 0xf0) === 0x20));
  const sixToFour = bytes[0] === 0x20 && bytes[1] === 0x02;
  return special2001 || sixToFour;
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  const bytes = parseIpBytes(host);
  return bytes ? isPrivateIp(bytes) : false;
}

export function validateSubscriptionUrl(raw: string, allowPrivate = false): URL {
  const value = raw.trim();
  if (new TextEncoder().encode(value).byteLength > LIMITS.maxUrlBytes) {
    throw new Error(`订阅链接超过 ${fmtBytes(LIMITS.maxUrlBytes)} 限制`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("订阅链接格式不正确，需要 http(s):// 开头的完整 URL");
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error("订阅链接仅支持 http(s) 协议");
  if (parsed.username || parsed.password) throw new Error("订阅链接不能包含账号或密码");
  if (!allowPrivate && isPrivateHostname(parsed.hostname)) {
    throw new Error("默认阻止本机、私网或链路本地订阅地址；如确有需要请显式允许内网订阅");
  }
  return parsed;
}

function assertProfileCapacity(additional = 1): void {
  if (profiles.length + additional > LIMITS.maxProfiles) {
    throw new Error(`最多保存 ${LIMITS.maxProfiles} 个订阅，请先删除不需要的配置`);
  }
}

/** Validates like the real clients do, then simulates download + parse. */
export async function importProfile(
  input: ImportInput,
  options: ImportOptions = {},
): Promise<Profile> {
  if (input.kind === "url") {
    validateSubscriptionUrl(input.url, options.allowPrivate);
  }
  if (input.kind === "links") {
    const bytes = new TextEncoder().encode(input.text).byteLength;
    if (bytes > LIMITS.maxClipboardBytes) throw new Error("分享链接内容超过 1 MiB 限制");
  }
  if (importInFlight) throw new Error("已有订阅导入正在进行，请稍候");
  importInFlight = true;
  try {
    await new Promise((r) => setTimeout(r, 900 + Math.random() * 700));
    assertProfileCapacity();

    if (input.kind === "url") {
      const parsed = validateSubscriptionUrl(input.url, options.allowPrivate);
      const profile = makeProfile(parsed.hostname, "url", input.url.trim(), Math.round(rnd(8, 24)));
      profiles = [...profiles, profile];
      notifyProfileListChanged();
      return profile;
    }

    if (input.kind === "links") {
      const lines = input.text
        .split(/\s+/)
        .filter((l) => /^(ss|ssr|vmess|vless|trojan|hysteria2?|tuic):\/\//i.test(l));
      if (lines.length === 0) {
        throw new Error("未识别到分享链接，支持 ss:// vmess:// vless:// trojan:// hysteria2:// tuic://");
      }
      if (lines.length > LIMITS.maxNodesPerProfile) throw new Error(`单次最多导入 ${LIMITS.maxNodesPerProfile} 个节点`);
      if (lines.some((line) => line.length > LIMITS.maxLinkLength)) throw new Error("单条分享链接过长");
      const profile = makeProfile(`剪贴板导入 · ${lines.length} 节点`, "links", undefined, lines.length);
      profiles = [...profiles, profile];
      notifyProfileListChanged();
      return profile;
    }

    const profile = makeProfile(`GlassNet 备用线路 ${profiles.length + 1}`, "demo", undefined, Math.round(rnd(10, 20)));
    profiles = [...profiles, profile];
    notifyProfileListChanged();
    return profile;
  } finally {
    importInFlight = false;
  }
}

export async function refreshProfile(id: string): Promise<Profile> {
  await new Promise((r) => setTimeout(r, 700 + Math.random() * 600));
  const current = profiles.find((p) => p.id === id);
  if (!current) throw new Error("订阅已被删除，无法更新");
  const nodes = generateProfileNodes(current.name + Math.random(), current.nodeCount);
  const updated: Profile = {
    ...current,
    updatedAt: Date.now(),
    trafficUpdatedAt: Date.now(),
    download: current.download + Math.round(rnd(0.1, 2) * GB),
    nodes,
  };
  profiles = profiles.map((p) => (p.id === id ? updated : p));
  notifyProfileListChanged();
  if (id === activeProfileId) notifyProfileActivated();
  return updated;
}

export async function refreshTraffic(id: string): Promise<Profile> {
  await new Promise((r) => setTimeout(r, 450 + Math.random() * 450));
  const current = profiles.find((p) => p.id === id);
  if (!current) throw new Error("订阅已被删除，无法更新流量");
  const updated: Profile = {
    ...current,
    upload: current.upload + Math.round(rnd(0.01, 0.3) * GB),
    download: current.download + Math.round(rnd(0.05, 0.8) * GB),
    trafficUpdatedAt: Date.now(),
  };
  profiles = profiles.map((p) => (p.id === id ? updated : p));
  notifyProfileListChanged();
  return updated;
}

export function activateProfile(id: string): boolean {
  if (!profiles.some((p) => p.id === id)) return false;
  activeProfileId = id;
  notifyProfileActivated();
  return true;
}

export function removeProfile(id: string): boolean {
  const target = profiles.find((p) => p.id === id);
  if (!target) return false;
  profiles = profiles.filter((p) => p.id !== id);
  if (activeProfileId === id) {
    activeProfileId = profiles[0]?.id ?? null;
    notifyProfileActivated();
  }
  if (profiles.length === 0 && runtimeStatus.running) {
    clearActiveConnections();
    runtimeStatus = { ...runtimeStatus, running: false, systemProxy: false };
    pushOperationLog("最后一个订阅已删除，模拟内核已停止");
  }
  notifyProfileListChanged();
  return true;
}

function notifyProfileActivated() {
  window.dispatchEvent(new CustomEvent(PROFILE_ACTIVATED));
}

function notifyProfileListChanged() {
  window.dispatchEvent(new CustomEvent(PROFILE_LIST_CHANGED));
}
