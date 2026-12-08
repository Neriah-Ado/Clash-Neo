import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeConnections,
  fetchConnections,
  fetchConnectionTotals,
  fetchLogs,
  fmtBytes,
  importProfile,
  loadProfile,
  makeGroups,
  setCoreRunning,
  validateSubscriptionUrl,
} from "./mock";

afterEach(() => {
  vi.useRealTimers();
  loadProfile.targetConnections = 9;
});

describe("mock runtime safety", () => {
  it("formats byte counters without NaN or overflow garbage", () => {
    expect(fmtBytes(Number.NaN)).toBe("—");
    expect(fmtBytes(Number.POSITIVE_INFINITY)).toBe("—");
    expect(fmtBytes(Number.MAX_SAFE_INTEGER + 1)).toBe("大量数据");
    expect(fmtBytes(1023)).toBe("1023 B");
    expect(fmtBytes(1024)).toBe("1.0 KB");
  });

  it("returns no phantom groups for an empty profile", () => {
    expect(makeGroups([])).toEqual([]);
  });

  it("returns immutable connection snapshots so memoized rows refresh", async () => {
    loadProfile.targetConnections = 1;
    const first = await fetchConnections();
    const firstRow = first[0];
    const oldUp = firstRow.up;
    const second = await fetchConnections();
    expect(second[0]).not.toBe(firstRow);
    expect(firstRow.up).toBe(oldUp);
    expect(second[0].up).toBeGreaterThanOrEqual(oldUp);
  });

  it("closes only existing connections and reports the real count", async () => {
    loadProfile.targetConnections = 3;
    const rows = await fetchConnections();
    expect(await closeConnections([rows[0].id, "missing"])).toBe(1);
    expect(await closeConnections([rows[0].id])).toBe(0);
  });

  it("keeps session totals monotonic when connections close", async () => {
    loadProfile.targetConnections = 3;
    const before = await fetchConnectionTotals();
    await closeConnections();
    const after = await fetchConnectionTotals();
    expect(after.up).toBeGreaterThanOrEqual(before.up);
    expect(after.down).toBeGreaterThanOrEqual(before.down);
  });

  it("uses unique log ids across batches", async () => {
    const [first, second] = await Promise.all([fetchLogs(), fetchLogs()]);
    const ids = [...first, ...second].map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("does not recreate connections while the core is stopped", async () => {
    loadProfile.targetConnections = 3;
    await setCoreRunning(true);
    const before = await fetchConnections();
    await setCoreRunning(false);
    expect(await fetchConnections()).toEqual([]);
    await setCoreRunning(true);
    const after = await fetchConnections();
    expect(after).toHaveLength(3);
    expect(after.some((row) => before.some((old) => old.id === row.id))).toBe(false);
  });
});

describe("subscription URL validation", () => {
  it("accepts public http(s) URLs", () => {
    expect(validateSubscriptionUrl("https://example.com/sub?token=x").hostname).toBe("example.com");
    expect(validateSubscriptionUrl("http://example.net/config").protocol).toBe("http:");
  });

  it.each([
    "file:///etc/passwd",
    "ftp://example.com/config",
    "https://user:pass@example.com/sub",
    "https://127.0.0.1/sub",
    "https://10.1.2.3/sub",
    "https://172.16.0.1/sub",
    "https://192.168.1.2/sub",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/sub",
    "https://192.0.0.1/sub",
    "https://192.0.2.1/sub",
    "https://198.51.100.1/sub",
    "https://203.0.113.1/sub",
    "https://[::1]/sub",
    "https://[::ffff:127.0.0.1]/sub",
    "https://[fe80::1]/sub",
    "https://[fe90::1]/sub",
    "https://[febf::1]/sub",
    "https://[fec0::1]/sub",
    "https://[feff::1]/sub",
    "https://[2001:db8::1]/sub",
    "https://[2001::1]/sub",
    "https://[2002:7f00:1::1]/sub",
    "https://localhost/sub",
  ])("rejects unsafe URL %s", (url) => {
    expect(() => validateSubscriptionUrl(url)).toThrow();
  });

  it("allows private addresses only after explicit opt-in", () => {
    expect(() => validateSubscriptionUrl("https://127.0.0.1/sub", true)).not.toThrow();
  });

  it("rejects subscription URLs larger than 16 KiB", () => {
    const huge = `https://example.com/${"a".repeat(16 * 1024)}`;
    expect(() => validateSubscriptionUrl(huge)).toThrow("订阅链接超过");
  });

  it("caps clipboard imports at 1000 nodes", async () => {
    vi.useFakeTimers();
    const text = Array.from({ length: 1001 }, (_, index) => `ss://node-${index}`).join(" ");
    const promise = importProfile({ kind: "links", text });
    const assertion = expect(promise).rejects.toThrow("单次最多导入 1000 个节点");
    await vi.runAllTimersAsync();
    await assertion;
  });

  it("rejects concurrent imports across component instances", async () => {
    vi.useFakeTimers();
    const first = importProfile({ kind: "demo" });
    const second = importProfile({ kind: "demo" });
    await expect(second).rejects.toThrow("已有订阅导入正在进行");
    await vi.runAllTimersAsync();
    await expect(first).resolves.toBeDefined();
  });
});
