const path = require("node:path");
const { fileURLToPath } = require("node:url");

const hardenedSessions = new WeakSet();
const hardenedContents = new WeakSet();

function isAllowedExternalUrl(value) {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

function isAllowedFileUrl(value, distDir) {
  try {
    const url = new URL(value);
    if (url.protocol !== "file:" || url.hostname !== "") return false;
    const root = path.resolve(distDir);
    const requested = path.resolve(fileURLToPath(url));
    const relative = path.relative(root, requested);
    return (
      relative === "" ||
      (!relative.startsWith("..") && !path.isAbsolute(relative))
    );
  } catch {
    return false;
  }
}

function hardenSession(session, distDir) {
  if (hardenedSessions.has(session)) return;
  hardenedSessions.add(session);
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedFileUrl(details.url, distDir) });
  });
  session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  session.setPermissionCheckHandler(() => false);
}

function hardenContents(contents, { distDir, openExternal }) {
  hardenSession(contents.session, distDir);
  if (hardenedContents.has(contents)) return;
  hardenedContents.add(contents);

  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      Promise.resolve(openExternal(url)).catch(() => {});
    }
    return { action: "deny" };
  });
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-frame-navigate", (event) => event.preventDefault());
  contents.on("will-redirect", (event) => event.preventDefault());
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

function secureWebPreferences() {
  return {
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    sandbox: true,
    spellcheck: false,
    devTools: false,
    webviewTag: false,
    experimentalFeatures: false,
    allowRunningInsecureContent: false,
    safeDialogs: true,
    webSecurity: true,
  };
}

module.exports = {
  hardenContents,
  hardenSession,
  isAllowedExternalUrl,
  isAllowedFileUrl,
  secureWebPreferences,
};
