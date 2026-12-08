const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const path = require("node:path");

let mainWindow = null;
const smokeTest = process.env.CLASH_NEO_SMOKE === "1";
if (smokeTest) app.commandLine.appendSwitch("disable-gpu");

function safeExternalUrl(raw) {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function openExternal(raw) {
  const url = safeExternalUrl(raw);
  if (!url) return;
  void shell.openExternal(url).catch(() => {
    dialog.showErrorBox("无法打开浏览器", "系统未能打开外部链接。");
  });
}

function hardenContents(contents) {
  const session = contents.session;
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith("file://") });
  });
  session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.on("will-redirect", (event) => event.preventDefault());
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    autoHideMenuBar: true,
    backgroundColor: "#0b0e1a",
    title: "Clash-Neo",
    webPreferences: {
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
    },
  });

  win.webContents.once("did-finish-load", () => {
    if (smokeTest) app.quit();
  });
  win.webContents.on("did-fail-load", (_event, code, description) => {
    if (code === -3) return;
    dialog.showErrorBox(
      "Clash-Neo 加载失败",
      `本地界面加载失败（${code}）：${description}\n请重新安装或启动应用。`,
    );
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    dialog.showErrorBox(
      "Clash-Neo 渲染进程异常",
      `渲染进程已退出：${details.reason || "未知原因"}\n请重新启动应用。`,
    );
    app.quit();
  });
  win.webContents.on("unresponsive", () => {
    void dialog
      .showMessageBox(win, {
        type: "warning",
        buttons: ["等待", "重新加载", "退出"],
        defaultId: 0,
        cancelId: 0,
        message: "界面暂时无响应",
        detail: "可以选择等待一会、重新加载本地界面或退出应用。",
      })
      .then(({ response }) => {
        if (response === 1) win.webContents.reload();
        if (response === 2) app.quit();
      })
      .catch(() => {});
  });

  void win
    .loadFile(path.join(__dirname, "..", "dist", "index.html"))
    .catch((error) => {
      dialog.showErrorBox("Clash-Neo 启动失败", String(error));
      app.quit();
    });
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady()
    .then(() => {
      Menu.setApplicationMenu(null);
      app.on("web-contents-created", (_event, contents) => hardenContents(contents));
      mainWindow = createWindow();
    })
    .catch((error) => {
      dialog.showErrorBox("Clash-Neo 启动失败", String(error));
      app.quit();
    });

  app.on("window-all-closed", () => app.quit());
}
