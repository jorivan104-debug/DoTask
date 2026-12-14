'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, Menu, Notification, Tray, net, powerMonitor, shell, session } = require('electron');
const { notificationsUrl, pickNewAlerts, alertTarget, parseState } = require('./alerts');
const {
  createPkcePair,
  loginUrl,
  exchangeUrl,
  parseAuthDeepLink,
  isLoginNavigation,
  isInternalUrl,
} = require('./auth');

const APP_URL = process.env.DOTASK_APP_URL || 'https://dotaskweb.app-sprint.com';
const API_URL = process.env.DOTASK_API_URL || 'https://api.app-sprint.com';
const PROTOCOL = 'dotask';
const SESSION_COOKIE = 'dotask_session';
const POLL_MS = 60 * 1000;
const ICON = path.join(__dirname, 'assets', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'assets', 'tray.png');
/** Arrancada por Windows al iniciar sesión: empieza oculta en la bandeja. */
const STARTED_HIDDEN = process.argv.includes('--hidden');

/** @type {Tray | null} */
let tray = null;
/** true cuando el usuario eligió "Salir" (cerrar la ventana solo la oculta). */
let quitting = false;
let pollTimer = null;
let trayHintShown = false;

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** Verificador PKCE del login en curso (solo en memoria). */
let pendingVerifier = null;

// Una sola instancia: los enlaces dotask:// llegan a la ventana ya abierta.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }

  app.on('second-instance', (_event, argv) => {
    const link = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
    if (link) handleDeepLink(link);
    focusWindow();
  });

  // macOS entrega los enlaces por este evento.
  app.on('open-url', (event, link) => {
    event.preventDefault();
    handleDeepLink(link);
  });

  app.whenReady().then(() => {
    // Windows exige un AppUserModelID para mostrar notificaciones con el nombre de la app.
    app.setAppUserModelId('com.appsprint.dotask');
    const ua = session.defaultSession.getUserAgent();
    session.defaultSession.setUserAgent(`${ua} DoTaskDesktop/${app.getVersion()}`);
    createWindow({ show: !STARTED_HIDDEN });
    createTray();
    applyLoginItem(readState().openAtLogin);
    startAlerts();

    // Arranque en frío desde un enlace dotask:// (Windows lo pasa en argv).
    const link = process.argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
    if (link) handleDeepLink(link);
  });

  // DoTask sigue en la bandeja para seguir avisando; solo "Salir" la cierra.
  app.on('window-all-closed', () => {
    if (!tray) app.quit(); // sin bandeja no hay forma de volver a abrirla
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else focusWindow();
  });
}

function createWindow({ show = true } = {}) {
  mainWindow = new BrowserWindow({
    show,
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    title: 'DoTask',
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const contents = mainWindow.webContents;

  // Google no permite iniciar sesión en ventanas embebidas: el login va al navegador.
  contents.on('will-navigate', (event, target) => {
    if (isLoginNavigation(target, API_URL)) {
      event.preventDefault();
      startLogin();
    } else if (!isInternalUrl(target, APP_URL, API_URL)) {
      event.preventDefault();
      shell.openExternal(target);
    }
  });

  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('mailto:')) shell.openExternal(url);
    return { action: 'deny' };
  });

  contents.on('did-fail-load', (_event, errorCode, _description, validatedURL, isMainFrame) => {
    // -3 = navegación abortada (p. ej. una redirección): no es un error real.
    if (!isMainFrame || errorCode === -3) return;
    mainWindow.loadFile(path.join(__dirname, 'pages', 'offline.html'), {
      query: { retry: validatedURL || APP_URL },
    });
  });

  // Cerrar la ventana la oculta en la bandeja (las alertas siguen llegando).
  mainWindow.on('close', (event) => {
    if (quitting || !tray) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      new Notification({
        title: 'DoTask sigue activo',
        body: 'Te avisará de tus tareas desde la bandeja del sistema. Para cerrarlo del todo: clic derecho en el ícono → Salir.',
        icon: ICON,
        silent: true,
      }).show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(APP_URL);
}

function startLogin() {
  const { verifier, challenge } = createPkcePair();
  pendingVerifier = verifier;
  shell.openExternal(loginUrl(API_URL, challenge));
  mainWindow?.loadFile(path.join(__dirname, 'pages', 'login-waiting.html'), {
    query: { login: loginUrl(API_URL, challenge), app: APP_URL },
  });
}

function handleDeepLink(link) {
  const code = parseAuthDeepLink(link);
  if (!code) return;
  if (!mainWindow) createWindow();

  if (!pendingVerifier) {
    // La app se reinició durante el login: hay que empezar de nuevo.
    mainWindow.loadURL(`${APP_URL}/login?error=escritorio`);
    return;
  }
  const verifier = pendingVerifier;
  pendingVerifier = null;
  mainWindow.loadURL(exchangeUrl(API_URL, code, verifier));
  focusWindow();
}

function focusWindow() {
  if (!mainWindow) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// --- Bandeja del sistema e inicio con Windows ---

function createTray() {
  try {
    tray = new Tray(TRAY_ICON);
  } catch {
    tray = null; // sin bandeja (algunos escritorios Linux): la app se comporta como antes
    return;
  }
  tray.setToolTip('DoTask');
  tray.on('click', focusWindow);
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) return;
  const { openAtLogin } = readState();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir DoTask', click: focusWindow },
      { label: 'Mi día', click: () => openInApp('/') },
      { type: 'separator' },
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: openAtLogin,
        click: (item) => {
          writeState({ openAtLogin: item.checked });
          applyLoginItem(item.checked);
        },
      },
      { label: 'Buscar alertas ahora', click: () => void pollAlerts() },
      { type: 'separator' },
      {
        label: 'Salir',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

/** Con "Iniciar con Windows" la app arranca oculta al encender el equipo y da el resumen de la mañana. */
function applyLoginItem(enabled) {
  if (!app.isPackaged) return; // en desarrollo no se registra
  app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] });
}

// --- Alertas: notificaciones nativas a partir de la bandeja de DoTask ---

function statePath() {
  return path.join(app.getPath('userData'), 'alerts.json');
}

function readState() {
  try {
    return parseState(fs.readFileSync(statePath(), 'utf8'));
  } catch {
    return parseState('');
  }
}

function writeState(patch) {
  const next = { ...readState(), ...patch };
  try {
    fs.writeFileSync(statePath(), JSON.stringify(next));
  } catch {
    // sin disco: se vuelve a calcular en el próximo arranque
  }
  return next;
}

function startAlerts() {
  void pollAlerts();
  pollTimer = setInterval(() => void pollAlerts(), POLL_MS);
  // Al volver de suspensión revisa enseguida (p. ej. al abrir el portátil por la mañana).
  powerMonitor.on('resume', () => setTimeout(() => void pollAlerts(), 5000));
  powerMonitor.on('unlock-screen', () => void pollAlerts());
}

let polling = false;

async function pollAlerts() {
  if (polling) return;
  polling = true;
  try {
    const [cookie] = await session.defaultSession.cookies.get({ url: API_URL, name: SESSION_COOKIE });
    if (!cookie) return; // aún sin iniciar sesión
    const { lastSeen } = readState();
    const res = await net.fetch(notificationsUrl(API_URL, lastSeen), {
      headers: { Cookie: `${SESSION_COOKIE}=${cookie.value}`, Accept: 'application/json' },
    });
    if (!res.ok) return;
    const data = await res.json();
    const picked = pickNewAlerts(data.items ?? [], lastSeen);
    writeState({ lastSeen: picked.lastSeen });
    if (tray) tray.setToolTip(data.unread ? `DoTask · ${data.unread} alertas sin leer` : 'DoTask');
    for (const alert of picked.show) showAlert(alert);
  } catch {
    // sin conexión: se reintenta en el siguiente minuto
  } finally {
    polling = false;
  }
}

function showAlert(alert) {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: alert.title, body: alert.body, icon: ICON });
  notification.on('click', () => openInApp(alert.url));
  notification.show();
}

function openInApp(appPath) {
  focusWindow();
  mainWindow?.loadURL(alertTarget(APP_URL, appPath));
}

app.on('will-quit', () => {
  if (pollTimer) clearInterval(pollTimer);
});
