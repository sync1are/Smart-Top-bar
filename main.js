'use strict'

const {
  app, BrowserWindow, screen,
  ipcMain, Tray, Menu, globalShortcut, shell,
} = require('electron')
const path    = require('path')
const Store   = require('electron-store')
const stats   = require('./modules/stats')
const media   = require('./modules/media')
const launcher = require('./modules/launcher')
const aria    = require('./modules/aria')

// ── Persistence ───────────────────────────────────────────────────────────────
const store = new Store({
  defaults: {
    mode:           'autohide',   // 'autohide' | 'pinned' | 'hidden'
    hotkey:         'Ctrl+`',
    sections:       [0, 1, 2, 3, 4],
    ariaEndpoint:   'http://localhost:5000',
    currentSection: 0,
    aiProvider:     'openai',
    openaiKey:      '',
    geminiKey:      '',
    nvidiaKey:      '',
    barWidth:       100, // percentage of screen width
  },
})

// ── State ─────────────────────────────────────────────────────────────────────
let win            = null
let settingsWin    = null
let responseWin    = null
let tray           = null
let isBarVisible   = false   // window starts off-screen; showBar() animates it in
let cursorPoll     = null
let animTimer      = null    // active animation interval — prevents concurrent runs
let barY           = -40     // our tracked Y offset from display top (not getPosition!)
let hideCheckPoll  = null    // polls cursor while bar is visible to decide when to hide
let isExpanded     = false   // true when launcher dropdown is open (window enlarged)
const BAR_H        = 40
const EXPANDED_H   = 268     // bar (40) + 6 items × 38px + 10px padding

// ── Window ────────────────────────────────────────────────────────────────────
function createWindow () {
  const { bounds } = screen.getPrimaryDisplay()
  const widthPercent = store.get('barWidth') || 100
  const width = Math.floor(bounds.width * (widthPercent / 100))
  const x = Math.floor(bounds.x + (bounds.width - width) / 2)

  win = new BrowserWindow({
    width:           width,
    height:          BAR_H,
    x:               x,
    y:               bounds.y - BAR_H,   // start off-screen; animated in after load
    frame:           false,
    alwaysOnTop:     true,
    skipTaskbar:     true,
    resizable:       false,
    movable:         false,
    focusable:       false,
    transparent:     true,
    webPreferences: {
      nodeIntegration:  true,
      contextIsolation: false,
    },
  })

  // 'screen-saver' keeps the bar above all other windows incl. full-screen apps
  win.setAlwaysOnTop(true, 'screen-saver')
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))

  // ── Safety net: always reset focusable on blur ────────────────────────────
  win.on('blur', () => {
    if (win && !win.isDestroyed()) {
      win.setFocusable(false)
      collapseLauncher()
    }
  })

  win.webContents.on('did-finish-load', () => {
    win.webContents.send('set-mode', store.get('mode'))
    win.webContents.send('sections-update', store.get('sections'))
    applyMode(store.get('mode'))   // isBarVisible=false already; showBar() will animate in
  })
}

// ── Visibility ────────────────────────────────────────────────────────────────

/**
 * Animate the toolbar's Y position.
 * targetY is relative to the display top: 0 = fully visible, -BAR_H = hidden.
 */
function animateWindow (targetY, onComplete) {
  if (!win || win.isDestroyed()) return

  // Stop any animation already running
  if (animTimer) { clearInterval(animTimer); animTimer = null }

  const { bounds } = screen.getPrimaryDisplay()
  const widthPercent = store.get('barWidth') || 100
  const width = Math.floor(bounds.width * (widthPercent / 100))
  const x = Math.floor(bounds.x + (bounds.width - width) / 2)
  
  const startY     = barY           // our own tracked offset — always a known integer
  const endY       = targetY | 0    // ensure integer (targetY is always 0 or -BAR_H)

  if (startY === endY) { if (onComplete) onComplete(); return }

  const isShowing = endY > startY
  const duration  = isShowing ? 220 : 160
  const startTime = Date.now()

  animTimer = setInterval(() => {
    if (!win || win.isDestroyed()) { clearInterval(animTimer); animTimer = null; return }

    const t     = Math.min((Date.now() - startTime) / duration, 1)
    const eased = isShowing
      ? 1 - Math.pow(1 - t, 3)   // ease-out cubic — decelerates into view
      : t * t * t                  // ease-in  cubic — accelerates away

    barY = Math.round(startY + (endY - startY) * eased) | 0  // always a 32-bit int
    win.setPosition(x | 0, (bounds.y + barY) | 0)

    if (t >= 1) {
      clearInterval(animTimer); animTimer = null
      barY = endY
      win.setPosition(x | 0, (bounds.y + endY) | 0)  // exact final snap
      if (onComplete) onComplete()
    }
  }, 16)  // ~60 fps
}

function showBar () {
  if (isBarVisible || !win || win.isDestroyed()) return
  isBarVisible = true
  stopCursorPoll()
  stopHideCheck()   // cancel any stale hide-check
  const { bounds } = screen.getPrimaryDisplay()
  const widthPercent = store.get('barWidth') || 100
  const width = Math.floor(bounds.width * (widthPercent / 100))
  
  win.setSize(width | 0, BAR_H) // Restore normal bar height before animating in
  animateWindow(0, () => {
    // Only start hide-check AFTER animation is fully done —
    // this prevents any mid-animation cursor boundary glitch
    startHideCheck()
  })
}

function hideBar () {
  if (!isBarVisible || !win || win.isDestroyed()) return
  isBarVisible = false
  stopHideCheck()
  collapseLauncher()                           // close dropdown if open
  animateWindow(-BAR_H, () => {
    startCursorPoll()
    const { bounds } = screen.getPrimaryDisplay()
    const widthPercent = store.get('barWidth') || 100
    const width = Math.floor(bounds.width * (widthPercent / 100))
    
    if (!isBarVisible && win && !win.isDestroyed()) {
      win.setSize(width | 0, 0) // Set height to 0 automatically once it hides
    }
  })
}

function startCursorPoll () {
  if (cursorPoll) return
  cursorPoll = setInterval(() => {
    const pt = screen.getCursorScreenPoint()
    if (pt.y <= 0) showBar()   // cursor hit the very top edge
  }, 100)
}

function stopCursorPoll () {
  if (cursorPoll) { clearInterval(cursorPoll); cursorPoll = null }
}

// Polls while the bar is visible — hides when cursor moves below the bar.
// Running this in main avoids all renderer mouseleave edge-case glitches.
function startHideCheck () {
  if (hideCheckPoll || store.get('mode') !== 'autohide') return
  const { bounds } = screen.getPrimaryDisplay()
  hideCheckPoll = setInterval(() => {
    if (!isBarVisible || !win || win.isDestroyed()) { stopHideCheck(); return }
    const pt = screen.getCursorScreenPoint()
    const currentHeight = win.getSize()[1]
    // Hide only when cursor genuinely moves below the current window height
    if (pt.y > bounds.y + currentHeight) hideBar()
  }, 80)
}

function stopHideCheck () {
  if (hideCheckPoll) { clearInterval(hideCheckPoll); hideCheckPoll = null }
}

// ── Launcher dropdown ────────────────────────────────────────────────────────
function collapseLauncher () {
  if (!win || win.isDestroyed()) return
  isExpanded = false
  win.webContents.send('clear-launcher')   // tell renderer to hide suggestions
  // Window resizing is handled automatically by ResizeObserver in the renderer
  if (isBarVisible && store.get('mode') === 'autohide') startHideCheck()
}

function applyMode (mode) {
  store.set('mode', mode)
  stopCursorPoll()
  switch (mode) {
    case 'autohide':
      showBar()
      if (win && !win.isDestroyed()) win.webContents.send('set-mode', 'autohide')
      break
    case 'pinned':
      showBar()
      if (win && !win.isDestroyed()) win.webContents.send('set-mode', 'pinned')
      break
    case 'hidden':
      hideBar()
      if (win && !win.isDestroyed()) win.webContents.send('set-mode', 'hidden')
      break
  }
  updateTrayMenu()
}


// ── Tray ──────────────────────────────────────────────────────────────────────
function createTray () {
  tray = new Tray(path.join(__dirname, 'assets', 'tray.png'))
  tray.setToolTip('TopBar')
  updateTrayMenu()
}

function updateTrayMenu () {
  const mode     = store.get('mode')
  const sections = store.get('sections')
  const SECTION_NAMES = ['Media Player', 'Clock', 'System Stats', 'Quick Launch', 'ARIA']

  const menu = Menu.buildFromTemplate([
    {
      label: 'Mode',
      submenu: [
        { label: 'Auto-hide', type: 'radio', checked: mode === 'autohide', click: () => applyMode('autohide') },
        { label: 'Pinned',    type: 'radio', checked: mode === 'pinned',   click: () => applyMode('pinned')   },
        { label: 'Hidden',    type: 'radio', checked: mode === 'hidden',   click: () => applyMode('hidden')   },
      ],
    },
    {
      label: 'Sections',
      submenu: SECTION_NAMES.map((name, i) => ({
        label:   name,
        type:    'checkbox',
        checked: sections.includes(i),
        click:   (item) => toggleSection(i, item.checked),
      })),
    },
    { type: 'separator' },
    { label: 'ARIA Settings', click: () => openSettingsWindow() },
    { type: 'separator' },
    { label: 'Quit TopBar', click: () => app.quit() },
  ])

  tray.setContextMenu(menu)
}

function toggleSection (index, enabled) {
  let secs = store.get('sections')
  if (enabled  && !secs.includes(index)) secs.push(index)
  if (!enabled) secs = secs.filter(s => s !== index)
  secs.sort((a, b) => a - b)
  store.set('sections', secs)
  if (win && !win.isDestroyed()) win.webContents.send('sections-update', secs)
  updateTrayMenu()
}

// ── Windows for ARIA ──────────────────────────────────────────────────────────
function openSettingsWindow () {
  if (settingsWin) {
    settingsWin.focus()
    return
  }
  settingsWin = new BrowserWindow({
    width: 400,
    height: 480,
    backgroundColor: '#0d0d0d',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'))
  settingsWin.on('closed', () => settingsWin = null)
}

// ── IPC ───────────────────────────────────────────────────────────────────────
function setupIPC () {
  // Focus management (renderer → main)
  ipcMain.on('set-focusable', (_, focusable) => {
    if (!win || win.isDestroyed()) return
    win.setFocusable(focusable)
    if (focusable) {
      win.focus()
      // Re-assert skipTaskbar immediately after focus — reduces the OS taskbar flash
      // that occurs when a window gains keyboard focus on Windows.
      win.setSkipTaskbar(true)
    }
  })

  ipcMain.on('set-ignore-mouse-events', (_, ignore) => {
    if (!win || win.isDestroyed()) return
    win.setIgnoreMouseEvents(ignore, { forward: true })
  })

  // Auto-hide trigger — REMOVED: hide is now driven by main-process cursor poll
  // (mouseleave IPC caused oscillation at the window/screen boundary)

  // Media controls
  ipcMain.on('media-control', (_, action) => {
    media.control(action)
  })

  // App launcher
  ipcMain.handle('launch-app', async (_, query) => {
    return launcher.launch(query)
  })

  // ARIA Configuration
  ipcMain.on('open-settings', () => openSettingsWindow())
  
  ipcMain.handle('get-aria-config', () => ({
    aiProvider: store.get('aiProvider'),
    openaiKey: store.get('openaiKey'),
    geminiKey: store.get('geminiKey'),
    nvidiaKey: store.get('nvidiaKey'),
    aiModel: store.get('aiModel'),
    barWidth: store.get('barWidth')
  }))
  
  ipcMain.on('save-aria-config', (e, conf) => {
    store.set('aiProvider', conf.aiProvider)
    store.set('openaiKey', conf.openaiKey)
    store.set('geminiKey', conf.geminiKey)
    store.set('nvidiaKey', conf.nvidiaKey)
    store.set('aiModel', conf.aiModel)
    store.set('barWidth', conf.barWidth)

    // Apply new width immediately if bar is visible
    if (isBarVisible && win && !win.isDestroyed()) {
      const { bounds } = screen.getPrimaryDisplay()
      const width = Math.floor(bounds.width * (conf.barWidth / 100))
      win.setSize(width | 0, win.getSize()[1] | 0)
      animateWindow(barY) // Re-center and snap to current Y
    }
  })

  // ARIA query
  ipcMain.handle('aria-query', async (_, messages) => {
    const config = {
      provider: store.get('aiProvider'),
      openaiKey: store.get('openaiKey'),
      geminiKey: store.get('geminiKey'),
      nvidiaKey: store.get('nvidiaKey'),
      endpoint: store.get('ariaEndpoint'),
      aiModel: store.get('aiModel')
    }

    return await aria.query(messages, config)
  })

  // Config snapshot
  ipcMain.handle('get-config', () => ({
    mode:           store.get('mode'),
    sections:       store.get('sections'),
    currentSection: store.get('currentSection'),
    ariaEndpoint:   store.get('ariaEndpoint'),
  }))

  ipcMain.on('expand-aria', () => {
    if (!win || win.isDestroyed()) return
    isExpanded = true
    // Window sizing is fully driven by ResizeObserver in renderer
  })

  ipcMain.on('resize-window', (_, height) => {
    if (!win || win.isDestroyed() || !isBarVisible) return
    const { bounds } = screen.getPrimaryDisplay()
    const widthPercent = store.get('barWidth') || 100
    const width = Math.floor(bounds.width * (widthPercent / 100))
    win.setSize(width | 0, Math.max(BAR_H, height | 0))
  })

  // Launcher — expand window for dropdown, search, launch by path
  ipcMain.on('expand-launcher', () => {
    if (isExpanded || !win || win.isDestroyed()) return
    isExpanded = true
    // Window sizing is fully driven by ResizeObserver in renderer
  })

  ipcMain.on('collapse-launcher', () => {
    if (!isExpanded) return
    collapseLauncher()
    // Window sizing is fully driven by ResizeObserver in renderer
    if (isBarVisible && store.get('mode') === 'autohide') startHideCheck()
  })

  ipcMain.handle('search-apps', (_, query) => {
    return launcher.search(query)
  })

  ipcMain.handle('launch-by-path', async (_, appPath) => {
    const err = await shell.openPath(appPath)
    return { success: !err, error: err || null }
  })

  ipcMain.on('open-url', (_, url) => {
    shell.openExternal(url)
  })

  ipcMain.on('set-section', (_, index) => {
    store.set('currentSection', index)
  })
}


// ── Polling ───────────────────────────────────────────────────────────────────
function startPolling () {
  stats.start((data) => {
    if (win && !win.isDestroyed() && win.webContents) {
      win.webContents.send('stats-update', data)
    }
  })

  media.start((data) => {
    if (win && !win.isDestroyed() && win.webContents) {
      win.webContents.send('media-update', data)
    }
  })
}

// ── Global shortcuts ──────────────────────────────────────────────────────────
function registerShortcuts () {
  const hotkey = store.get('hotkey')
  try {
    globalShortcut.register(hotkey, () => {
      if (isBarVisible) hideBar()
      else              showBar()
    })
  } catch (e) {
    console.warn('[shortcuts] Failed to register hotkey:', hotkey, e.message)
  }
}

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(() => {
  createWindow()
  createTray()
  setupIPC()
  startPolling()
  registerShortcuts()
  launcher.buildCache()
})

// Keep process alive even when all windows are closed (tray app)
app.on('window-all-closed', () => { /* intentional no-op */ })

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  stats.stop()
  media.stop()
})
