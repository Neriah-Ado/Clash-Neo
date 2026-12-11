import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const {
  hardenContents,
  isAllowedExternalUrl,
  isAllowedFileUrl,
  secureWebPreferences,
} = require("../../electron/security.cjs") as {
  hardenContents: (
    contents: unknown,
    options: { distDir: string; openExternal: (url: string) => Promise<void> },
  ) => void;
  isAllowedExternalUrl: (value: string) => boolean;
  isAllowedFileUrl: (value: string, distDir: string) => boolean;
  secureWebPreferences: () => Record<string, unknown>;
};

const distDir = path.resolve("dist");

describe("Electron security policy", () => {
  it("allows only credential-free HTTP(S) external links", () => {
    expect(isAllowedExternalUrl("https://example.com")).toBe(true);
    expect(isAllowedExternalUrl("http://example.com")).toBe(true);
    expect(isAllowedExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isAllowedExternalUrl("https://user:pass@example.com")).toBe(false);
  });

  it("allows only normalized files inside dist", () => {
    expect(
      isAllowedFileUrl(pathToFileURL(path.join(distDir, "index.html")).href, distDir),
    ).toBe(true);
    expect(
      isAllowedFileUrl(pathToFileURL(path.resolve("outside.txt")).href, distDir),
    ).toBe(false);
    expect(isAllowedFileUrl("file://attacker-host/share/file", distDir)).toBe(false);
    expect(isAllowedFileUrl("https://example.com", distDir)).toBe(false);
    expect(
      isAllowedFileUrl(`${pathToFileURL(distDir).href}/%2e%2e/outside.txt`, distDir),
    ).toBe(false);
  });

  it("hardens a session once and denies non-dist requests and permissions", () => {
    const requestHandler = vi.fn();
    const permissionRequest = vi.fn();
    const permissionCheck = vi.fn();
    const onBeforeRequest = vi.fn((handler) => requestHandler.mockImplementation(handler));
    const session = {
      webRequest: { onBeforeRequest },
      setPermissionRequestHandler: permissionRequest,
      setPermissionCheckHandler: permissionCheck,
    };
    const contents = {
      session,
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
    };
    const options = { distDir, openExternal: vi.fn(async () => {}) };

    hardenContents(contents, options);
    hardenContents(contents, options);

    expect(onBeforeRequest).toHaveBeenCalledOnce();
    expect(permissionRequest).toHaveBeenCalledOnce();
    expect(permissionCheck).toHaveBeenCalledOnce();

    const callback = vi.fn();
    requestHandler({ url: pathToFileURL(path.join(distDir, "app.js")).href }, callback);
    expect(callback).toHaveBeenLastCalledWith({ cancel: false });
    requestHandler({ url: "https://example.com" }, callback);
    expect(callback).toHaveBeenLastCalledWith({ cancel: true });
    requestHandler({ url: "file://attacker-host/share/file" }, callback);
    expect(callback).toHaveBeenLastCalledWith({ cancel: true });
  });

  it("denies navigation and windows while forwarding safe external links", () => {
    const handlers = new Map<string, (...args: any[]) => void>();
    let windowHandler: ((details: { url: string }) => { action: string }) | undefined;
    const openExternal = vi.fn(async () => {});
    const contents = {
      session: {
        webRequest: { onBeforeRequest: vi.fn() },
        setPermissionRequestHandler: vi.fn(),
        setPermissionCheckHandler: vi.fn(),
      },
      setWindowOpenHandler: (handler: typeof windowHandler) => {
        windowHandler = handler;
      },
      on: (event: string, handler: (...args: any[]) => void) => handlers.set(event, handler),
    };

    hardenContents(contents, { distDir, openExternal });
    hardenContents(contents, { distDir, openExternal });

    expect(windowHandler?.({ url: "https://example.com" })).toEqual({ action: "deny" });
    expect(windowHandler?.({ url: "javascript:alert(1)" })).toEqual({ action: "deny" });
    expect(openExternal).toHaveBeenCalledOnce();
    for (const event of [
      "will-navigate",
      "will-frame-navigate",
      "will-redirect",
      "will-attach-webview",
    ]) {
      const preventDefault = vi.fn();
      handlers.get(event)?.({ preventDefault });
      expect(preventDefault).toHaveBeenCalledOnce();
    }
  });

  it("keeps the renderer sandboxed", () => {
    expect(secureWebPreferences()).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      devTools: false,
      webviewTag: false,
      experimentalFeatures: false,
      allowRunningInsecureContent: false,
      safeDialogs: true,
      webSecurity: true,
    });
  });
});
