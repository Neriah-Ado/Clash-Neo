import { describe, expect, it } from "vitest";
import type { Rule } from "../types";
import { explainRule, normalizeRuleInput } from "./rule-matcher";

const rules: Rule[] = [
  { id: "1", type: "DomainSuffix", payload: "openai.com", proxy: "AI", size: 1 },
  { id: "2", type: "DomainKeyword", payload: "youtube", proxy: "Stream", size: 1 },
  { id: "3", type: "IP-CIDR", payload: "91.108.4.0/22", proxy: "Proxy", size: 1 },
  { id: "4", type: "GeoIP", payload: "CN", proxy: "DIRECT", size: 1 },
  { id: "5", type: "Match", payload: "", proxy: "FINAL", size: 1 },
];

describe("rule matcher", () => {
  it("matches domains case-insensitively and includes the apex", () => {
    expect(explainRule("API.OPENAI.COM.", rules).policy).toBe("AI");
    expect(explainRule("openai.com", rules).policy).toBe("AI");
  });

  it("does not match a suffix lookalike", () => {
    expect(explainRule("notopenai.com", rules).policy).toBe("FINAL");
  });

  it("uses first-match-wins ordering", () => {
    const ordered: Rule[] = [
      { id: "k", type: "DomainKeyword", payload: "openai", proxy: "KEYWORD", size: 1 },
      ...rules,
    ];
    expect(explainRule("api.openai.com", ordered).policy).toBe("KEYWORD");
  });

  it("matches IPv4 CIDR boundaries", () => {
    expect(explainRule("91.108.4.0", rules).policy).toBe("Proxy");
    expect(explainRule("91.108.7.255", rules).policy).toBe("Proxy");
    expect(explainRule("91.108.8.0", rules).policy).toBe("FINAL");
  });

  it("matches simulated CN addresses", () => {
    expect(explainRule("127.0.0.1", rules).policy).toBe("DIRECT");
    expect(explainRule("192.168.1.1", rules).policy).toBe("DIRECT");
    expect(explainRule("[::1]", rules).policy).toBe("DIRECT");
  });

  it("falls back to Match and to REJECT without Match", () => {
    expect(explainRule("example.org", rules).policy).toBe("FINAL");
    expect(explainRule("example.org", rules.slice(0, 4)).policy).toBe("REJECT");
  });

  it.each(["", "https://example.com", "*.example.com", "999.1.1.1", "127.0.0.1:80"])(
    "rejects invalid input %s",
    (input) => {
      expect(() => normalizeRuleInput(input)).toThrow();
    },
  );
});
