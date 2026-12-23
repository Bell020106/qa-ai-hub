// ─────────────────────────────────────────────────────────────
// QA AI Hub 데스크톱 앱 (Electron)
// 앱을 켜면 ① 허브 서버(Next.js 독립 실행 서버) ② 실행 워커를
// 자식 프로세스로 띄우고, 서버가 준비되면 창에 화면을 연다.
// 데이터·AI 키(.env)는 사용자 데이터 폴더(%APPDATA%\QA AI Hub)에 둔다.
// ─────────────────────────────────────────────────────────────
const { app, BrowserWindow, Menu, screen, shell, dialog } = require("electron");
const { fork } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const APP_DIR = path.join(__dirname, "..");
const SERVER_JS = app.isPackaged
  ? path.join(process.resourcesPath, "server", "server.js")
  : path.join(APP_DIR, ".next", "standalone", "server.js");
const WORKER_JS = path.join(APP_DIR, "worker", "worker.mjs");

let dataDir;
let port;
let mainWindow;
const children = [];

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start);
}

async function start() {
  dataDir = app.getPath("userData");
  fs.mkdirSync(path.join(dataDir, "logs"), { recursive: true });
  writeEnvTemplate();
  buildMenu();

  const last = lastWindow();
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    ...last.bounds,
    minWidth: 480,
    minHeight: 480,
    title: "QA AI Hub",
    icon: path.join(APP_DIR, "build", "icon.png"),
    backgroundColor: "#f6f6fa",
    show: false,
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (last.maximized) mainWindow.maximize();
  });
  mainWindow.on("close", () => {
    try { fs.writeFileSync(windowFile(), JSON.stringify({ bounds: mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() })); } catch {}
  });
  mainWindow.loadURL(splash("허브 서버를 시작하는 중…"));
  wireWindow(mainWindow);

  if (!fs.existsSync(SERVER_JS)) {
    return fail(`서버 파일이 없습니다: ${SERVER_JS}\n먼저 'npm run desktop:prepare'로 빌드하세요.`);
  }

  port = await freePort(37800);
  const base = `http://127.0.0.1:${port}`;
  const nodeEnv = { ...process.env, ELECTRON_RUN_AS_NODE: "1", QA_HUB_DATA_DIR: dataDir };

  spawn("server", SERVER_JS, {
    cwd: path.dirname(SERVER_JS),
    env: { ...nodeEnv, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1" },
  });

  try {
    await waitFor(`${base}/api/projects`, 30000);
  } catch {
    return fail(`허브 서버가 30초 안에 시작되지 않았습니다.\n로그: ${path.join(dataDir, "logs", "server.log")}`);
  }

  // 워커는 사용자 데이터 폴더에서 실행 → 그 폴더의 .env(AI 키)를 읽는다
  spawn("worker", WORKER_JS, {
    cwd: dataDir,
    env: { ...nodeEnv, HUB_URL: base, WORKER_ID: "desktop-worker", WORKER_BROWSER_CHANNEL: "msedge", WORKER_CONCURRENCY: "3" },
  });

  mainWindow.loadURL(base);
}

function spawn(name, script, opts) {
  const log = fs.createWriteStream(path.join(dataDir, "logs", `${name}.log`), { flags: "a" });
  log.write(`\n===== ${new Date().toISOString()} ${name} 시작 =====\n`);
  const child = fork(script, [], { ...opts, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on("exit", (code) => {
    log.write(`===== ${name} 종료 (code ${code}) =====\n`);
    if (!app.isQuitting && name === "server") fail(`허브 서버가 종료되었습니다 (code ${code}).\n로그: ${path.join(dataDir, "logs", "server.log")}`);
  });
  children.push(child);
  return child;
}

const windowFile = () => path.join(dataDir, "window.json");

/** 지난번에 닫을 때의 창 크기와 위치. 그 자리에 모니터가 없으면 처음 크기로 연다 */
function lastWindow() {
  try {
    const { bounds: b, maximized } = JSON.parse(fs.readFileSync(windowFile(), "utf8"));
    if (![b.x, b.y, b.width, b.height].every(Number.isInteger)) return {};
    // 창 위쪽(제목 표시줄)이 보여야 끌어 옮길 수 있다
    const seen = screen.getAllDisplays().some(({ workArea: a }) => b.x + b.width > a.x + 100 && b.x < a.x + a.width - 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 50);
    return seen ? { bounds: { x: b.x, y: b.y, width: b.width, height: b.height }, maximized: maximized === true } : {};
  } catch {
    return {};
  }
}

function wireWindow(win) {
  // 앱 안의 링크(데모 화면, 스크린샷, 내보내기)는 앱 창으로, 외부 링크는 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${port}`)) {
      return { action: "allow", overrideBrowserWindowOptions: { width: 1100, height: 860, icon: path.join(APP_DIR, "build", "icon.png") } };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });
}

function buildMenu() {
  const template = [
    {
      label: "파일",
      submenu: [
        { label: "데이터·설정 폴더 열기 (.env, 로그)", click: () => shell.openPath(dataDir) },
        { label: "AI 키 설정 방법", click: showKeyHelp },
        { type: "separator" },
        { label: "종료", role: "quit" },
      ],
    },
    {
      label: "보기",
      submenu: [
        { label: "새로고침", role: "reload" },
        { label: "확대", role: "zoomIn" },
        { label: "축소", role: "zoomOut" },
        { label: "원래 크기", role: "resetZoom" },
        { type: "separator" },
        { label: "개발자 도구", role: "toggleDevTools" },
      ],
    },
    {
      label: "도움말",
      submenu: [{ label: "QA AI Hub 정보", click: () => dialog.showMessageBox({ type: "info", title: "QA AI Hub", message: `QA AI Hub ${app.getVersion()}`, detail: "기획서 → PM 문의표 → 테스트 설계 → TC → 실행 → 결함\n반복 작성과 반복 수행은 시스템에, 판정은 QA에게." }) }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function showKeyHelp() {
  dialog
    .showMessageBox({
      type: "info",
      title: "AI 키 설정",
      message: "Claude로 실제 생성하려면 API 키를 넣으세요.",
      detail: `1. [폴더 열기]를 누릅니다.\n2. .env 파일을 메모장으로 열고 ANTHROPIC_API_KEY= 뒤에 키를 붙여 넣습니다.\n3. 앱을 다시 시작합니다.\n\n키가 없으면 데모 엔진·규칙 엔진으로 동작합니다.\n폴더: ${dataDir}`,
      buttons: ["폴더 열기", "닫기"],
    })
    .then((r) => r.response === 0 && shell.openPath(dataDir));
}

function writeEnvTemplate() {
  const p = path.join(dataDir, ".env");
  if (fs.existsSync(p)) return;
  fs.writeFileSync(
    p,
    [
      "# QA AI Hub 설정 — 값을 바꾼 뒤 앱을 다시 시작하세요.",
      "# 비워 두면 데모/규칙 엔진으로 동작합니다 (API 비용 0원).",
      "ANTHROPIC_API_KEY=",
      "CLAUDE_MODEL=claude-opus-5-5",
      "",
      "# Jira 연동 (선택)",
      "JIRA_BASE_URL=",
      "JIRA_EMAIL=",
      "JIRA_API_TOKEN=",
      "JIRA_PROJECT_KEY=QA",
      "",
      "# 테스트 계정 (선택) — 로그인·준비 동작의 값에 {{TEST_PASSWORD}}처럼 써서 불러옵니다. 이름은 TEST_로 시작해야 합니다.",
      "# TEST_PASSWORD=",
      "",
    ].join("\r\n"),
    "utf8",
  );
}

function fail(message) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(splash(message, true));
}

function splash(message, isError = false) {
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;height:100vh;display:grid;place-items:center;background:#f6f6fa;font-family:"Malgun Gothic",system-ui,sans-serif;color:#1d1d27}
    .b{text-align:center;max-width:640px;padding:24px}.m{width:64px;height:64px;border-radius:16px;background:#5b3cc4;color:#fff;display:grid;place-items:center;font-weight:800;font-size:24px;margin:0 auto 18px}
    p{white-space:pre-wrap;color:${isError ? "#d0342c" : "#6b6b7b"};line-height:1.6}
    .s{width:22px;height:22px;border:3px solid #5b3cc4;border-right-color:transparent;border-radius:50%;animation:r .8s linear infinite;margin:12px auto}@keyframes r{to{transform:rotate(360deg)}}
  </style><div class="b"><div class="m">QA</div><h2>QA AI Hub</h2>${isError ? "" : '<div class="s"></div>'}<p>${message.replace(/</g, "&lt;")}</p></div>`;
  return "data:text/html;charset=utf-8," + encodeURIComponent(html);
}

function freePort(start) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      const srv = net.createServer();
      srv.once("error", () => tryPort(p + 1));
      srv.once("listening", () => srv.close(() => resolve(p)));
      srv.listen(p, "127.0.0.1");
    };
    tryPort(start);
  });
}

async function waitFor(url, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("timeout");
}

// 창이 모두 닫힌 뒤에 서버를 끈다. 먼저 끄면 닫기를 취소했을 때 저장할 곳이 없다
app.on("will-quit", () => {
  app.isQuitting = true;
  for (const c of children) {
    try { c.kill(); } catch {}
  }
});
// 고치던 글이 있으면 창을 닫거나 새로고침하기 전에 묻는다. Electron은 묻는 창을 띄워 주지 않고 그냥 멈춘다
app.on("browser-window-created", (_, win) => {
  win.webContents.on("will-prevent-unload", (e) => {
    const picked = dialog.showMessageBoxSync(win, {
      type: "question",
      title: "QA AI Hub",
      message: "저장하지 않은 내용이 있습니다.",
      detail: "나가면 고치던 글이 사라집니다.",
      buttons: ["나가기", "계속 쓰기"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (picked === 0) e.preventDefault(); // 여기서 preventDefault는 '막지 말고 나가라'는 뜻
  });
});
app.on("window-all-closed", () => app.quit());
