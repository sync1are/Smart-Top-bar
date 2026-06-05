/* global require */
'use strict'

const { ipcRenderer } = require('electron')

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// State
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let currentSection  = 0
let currentMode     = 'autohide'
let enabledSections = [0, 1, 2, 3, 4]
let isPlaying       = false
let scrollCooldown  = false
let toastTimer      = null

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Mouse Pass-Through Logic for empty spaces
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
window._overSolid = true;

document.addEventListener('mousemove', (e) => {
  const overSolid = e.target.closest('#bar, #suggestions, #aria-expanded, #toast') !== null;
  if (window._overSolid !== overSolid) {
    window._overSolid = overSolid;
    ipcRenderer.send('set-ignore-mouse-events', !overSolid);
  }
});

document.addEventListener('mouseleave', () => {
  if (window._overSolid) {
    window._overSolid = false;
    ipcRenderer.send('set-ignore-mouse-events', true);
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// DOM references
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const bar            = document.getElementById('bar')
const suggestions    = document.getElementById('suggestions')
const ariaExpandedEl = document.getElementById('aria-expanded')

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Window Auto-Resizing
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const sizeObserver = new ResizeObserver(() => {
  let neededHeight = 40; // BAR_H
  
  if (suggestions && suggestions.style.display !== 'none') {
    const rect = suggestions.getBoundingClientRect();
    if (rect.bottom > neededHeight) neededHeight = rect.bottom + 15;
  }
  
  if (ariaExpandedEl && ariaExpandedEl.style.display !== 'none') {
    const rect = ariaExpandedEl.getBoundingClientRect();
    if (rect.bottom > neededHeight) neededHeight = rect.bottom + 15;
  }
  
  ipcRenderer.send('resize-window', Math.ceil(neededHeight));
});

if (suggestions) sizeObserver.observe(suggestions);
if (ariaExpandedEl) sizeObserver.observe(ariaExpandedEl);

const centerZone     = document.getElementById('center-zone')
const allSections    = document.querySelectorAll('.section')
const allDots        = document.querySelectorAll('.dot')
const albumArt       = document.getElementById('album-art')
const albumPlaceholder = document.getElementById('album-placeholder')
const mediaTitle     = document.getElementById('media-title')
const mediaSub       = document.getElementById('media-sub')
const s0Title        = document.getElementById('s0-title')
const s0Sub          = document.getElementById('s0-sub')
const clockTime      = document.getElementById('clock-time')
const clockDay       = document.getElementById('clock-day')
const clockDate      = document.getElementById('clock-date')
const cpuBar         = document.getElementById('cpu-bar')
const gpuBar         = document.getElementById('gpu-bar')
const ramBar         = document.getElementById('ram-bar')
const cpuVal         = document.getElementById('cpu-val')
const gpuVal         = document.getElementById('gpu-val')
const ramVal         = document.getElementById('ram-val')
const launcherInput  = document.getElementById('launcher-input')
const ariaInput      = document.getElementById('aria-input')
const iconPlay       = document.getElementById('icon-play')
const iconPause      = document.getElementById('icon-pause')
const mediaProgressBar = document.getElementById('media-progress-bar')
const toast          = document.getElementById('toast')

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Launcher state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let sugResults    = []    // [{name, path}] from last search
let sugSelIdx     = 0     // currently highlighted row index
let sugDebounce   = null  // debounce timer for search IPC
let sugExpanded   = false // true while dropdown is open

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Launcher helpers
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Deterministic hue per app name for the letter avatar
function sugColor (name) {
  const HUES = [210, 265, 340, 18, 155, 185, 290, 50, 170, 230]
  const code = (name.charCodeAt(0) || 0) + (name.charCodeAt(1) || 0)
  return `hsl(${HUES[code % HUES.length]}, 55%, 40%)`
}

function escHtml (s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Render the suggestions panel with current results and query
function renderSuggestions (query) {
  const total = sugResults.length + (query ? 1 : 0)  // apps + web option
  suggestions.innerHTML = ''

  sugResults.forEach((app, i) => {
    const el     = document.createElement('div')
    const isSel  = i === sugSelIdx
    el.className = 'sug-item' + (isSel ? ' sug-sel' : '')

    el.innerHTML = [
      `<div class="sug-avatar" style="background:${sugColor(app.name)}">`,
        escHtml(app.name[0].toUpperCase()),
      `</div>`,
      `<span class="sug-name">${escHtml(app.name)}</span>`,
      `<span class="sug-hint">${isSel ? '↵ open' : ''}</span>`,
    ].join('')

    el.addEventListener('mousedown', (e) => {
      e.preventDefault()   // keep input focused; blur fires AFTER mouseup otherwise
      launchByIdx(i)
    })
    el.addEventListener('mouseover', () => { sugSelIdx = i; renderSuggestions(launcherInput.value) })
    suggestions.appendChild(el)
  })

  if (query) {
    if (sugResults.length) {
      const sep = document.createElement('div'); sep.className = 'sug-sep'
      suggestions.appendChild(sep)
    }
    const webEl   = document.createElement('div')
    const isWebSel = sugSelIdx === sugResults.length
    webEl.className = 'sug-item sug-web' + (isWebSel ? ' sug-sel' : '')
    webEl.innerHTML = [
      `<div class="sug-avatar">`,
        `<svg viewBox="0 0 14 14" fill="none" width="12" height="12">`,
          `<circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.3"/>`,
          `<line x1="8.8" y1="8.8" x2="12" y2="12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>`,
        `</svg>`,
      `</div>`,
      `<span class="sug-name">Search for &ldquo;<strong>${escHtml(query)}</strong>&rdquo; on web</span>`,
      `<span class="sug-hint">${isWebSel ? '↵' : ''}</span>`,
    ].join('')
    webEl.addEventListener('mousedown', (e) => { e.preventDefault(); openWebSearch(query) })
    webEl.addEventListener('mouseover', () => { sugSelIdx = sugResults.length; renderSuggestions(launcherInput.value) })
    suggestions.appendChild(webEl)
  }

  suggestions.style.display = total > 0 ? 'block' : 'none'
}

function openWebSearch (query) {
  ipcRenderer.send('open-url', `https://www.google.com/search?q=${encodeURIComponent(query)}`)
  closeLauncher()
}

async function launchByIdx (idx) {
  if (idx < sugResults.length) {
    const app = sugResults[idx]
    await ipcRenderer.invoke('launch-by-path', app.path)
    showToast(`Launched ${app.name}`)
  } else {
    openWebSearch(launcherInput.value.trim())
    return
  }
  closeLauncher()
}

function closeLauncher () {
  sugExpanded  = false
  sugResults   = []
  suggestions.style.display = 'none'
  suggestions.innerHTML = ''
  launcherInput.value = ''
  launcherInput.blur()
  ipcRenderer.send('collapse-launcher')
  ipcRenderer.send('set-focusable', false)
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ARIA state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let ariaExpanded = false
let ariaHistory  = []
let ariaCurrentConvoId = null
const ariaResponseEl = document.getElementById('aria-response')
const ariaHistoryList = document.getElementById('aria-history-list')

function saveAriaConvo () {
  if (ariaHistory.length === 0) return
  const allConvos = JSON.parse(localStorage.getItem('aria_convos') || '[]')
  
  if (!ariaCurrentConvoId) {
    ariaCurrentConvoId = Date.now()
    const title = ariaHistory[0].content.substring(0, 40) + (ariaHistory[0].content.length > 40 ? '...' : '')
    allConvos.unshift({ id: ariaCurrentConvoId, title, history: ariaHistory, timestamp: Date.now() })
  } else {
    const idx = allConvos.findIndex(c => c.id === ariaCurrentConvoId)
    if (idx !== -1) {
      allConvos[idx].history = ariaHistory
      allConvos[idx].timestamp = Date.now()
    }
  }
  
  localStorage.setItem('aria_convos', JSON.stringify(allConvos.slice(0, 50))) // Keep last 50
}

function loadAriaConvo (id) {
  const allConvos = JSON.parse(localStorage.getItem('aria_convos') || '[]')
  const convo = allConvos.find(c => c.id === id)
  if (convo) {
    ariaCurrentConvoId = convo.id
    ariaHistory = convo.history
    renderAriaResponse()
    ariaHistoryList.style.display = 'none'
  }
}

function renderAriaResponse () {
  ariaResponseEl.innerHTML = ''
  ariaHistory.forEach(m => {
    const el = document.createElement('div')
    el.className = m.role === 'user' ? 'msg-user' : 'msg-bot'
    el.textContent = m.content
    ariaResponseEl.appendChild(el)
  })
  ariaResponseEl.scrollTop = ariaResponseEl.scrollHeight
  ariaResponseEl.style.display = 'flex'
}

function renderAriaHistoryList () {
  const allConvos = JSON.parse(localStorage.getItem('aria_convos') || '[]')
  ariaHistoryList.innerHTML = ''
  
  if (allConvos.length === 0) {
    ariaHistoryList.innerHTML = '<div style="text-align:center; color:var(--text-hint); padding:10px;">No history yet</div>'
  } else {
    allConvos.forEach(convo => {
      const el = document.createElement('div')
      el.className = 'history-item' + (convo.id === ariaCurrentConvoId ? ' active' : '')
      el.textContent = convo.title
      el.addEventListener('click', () => loadAriaConvo(convo.id))
      ariaHistoryList.appendChild(el)
    })
  }
  
  if (ariaHistoryList.style.display === 'none') {
    ariaHistoryList.style.display = 'flex'
    ariaResponseEl.style.display = 'none'
  } else {
    ariaHistoryList.style.display = 'none'
    if (ariaHistory.length > 0) ariaResponseEl.style.display = 'flex'
  }
}

function closeAria () {
  if (!ariaExpanded) return
  ariaExpanded = false
  ariaExpandedEl.style.display  = 'none'
  ariaHistoryList.style.display = 'none'
  // We NO LONGER clear ariaHistory here. It persists in memory.
  ariaInput.blur()
  ipcRenderer.send('collapse-launcher')
  ipcRenderer.send('set-focusable', false)
}

function newAriaConversation () {
  saveAriaConvo()
  ariaHistory = []
  ariaCurrentConvoId = null
  ariaResponseEl.innerHTML = ''
  ariaResponseEl.style.display = 'none'
  ariaHistoryList.style.display = 'none'
  ariaInput.value = ''
  ariaInput.placeholder = 'Ask ARIA…'
  ariaInput.focus()
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Initialise
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
async function init () {
  const cfg = await ipcRenderer.invoke('get-config')
  currentMode     = cfg.mode     || 'autohide'
  enabledSections = cfg.sections || [0, 1, 2, 3, 4]
  currentSection  = cfg.currentSection ?? 0
  if (!enabledSections.includes(currentSection)) currentSection = enabledSections[0] ?? 0

  switchSection(currentSection, false)
  startClock()
  bindEvents()
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Section switching
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function switchSection (idx, save = true) {
  // Validate against enabled list
  if (!enabledSections.includes(idx)) idx = enabledSections[0] ?? 0
  currentSection = idx

  allSections.forEach((s, i) => s.classList.toggle('active', i === idx))
  allDots.forEach((d, i)     => d.classList.toggle('active', i === idx))

  // Sections 3 & 4 are input sections — make focusable and hand off to renderer.
  // But DON'T auto-focus on scroll: requestFocus only when user explicitly clicks.
  // This prevents the taskbar flash that happens on every wheel scroll.
  if (idx === 3 || idx === 4) {
    // Visual switch only — keyboard focus comes when user clicks the input
    ipcRenderer.send('set-focusable', false)
    
    // Auto-expand ARIA if there's history when switching to its section
    if (idx === 4 && ariaHistory.length > 0) {
      ariaExpanded = true
      ariaExpandedEl.style.display = 'block'
      renderAriaResponse()
      ipcRenderer.send('expand-aria')
    }
  } else {
    // Defocus inputs cleanly before revoking focusability
    launcherInput.blur()
    ariaInput.blur()
    ipcRenderer.send('set-focusable', false)
  }

  if (save) ipcRenderer.send('set-section', idx)
}

function stepSection (delta) {
  // Collapse any floating panels when scrolling away
  ipcRenderer.send('collapse-launcher')
  
  const pos  = enabledSections.indexOf(currentSection)
  const next = (pos + delta + enabledSections.length) % enabledSections.length
  switchSection(enabledSections[next])
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Event binding
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function bindEvents () {
  // ── Scroll to switch sections ─────────────────────────────────────────────
  centerZone.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (scrollCooldown) return
    stepSection(e.deltaY > 0 ? 1 : -1)
    scrollCooldown = true
    setTimeout(() => { scrollCooldown = false }, 200)
  }, { passive: false })

  // ── Dot clicks ─────────────────────────────────────────────────────────────
  allDots.forEach(dot => {
    dot.addEventListener('click', () => {
      const idx = parseInt(dot.dataset.idx, 10)
      if (enabledSections.includes(idx)) switchSection(idx)
    })
  })

  // Auto-hide is handled entirely by the main-process cursor poll.
  // No mouseleave listener here — it caused oscillation at the window/screen boundary.

  // ── Media controls ─────────────────────────────────────────────────────────
  document.getElementById('btn-play').addEventListener('click', (e) => {
    e.stopPropagation()
    ipcRenderer.send('media-control', isPlaying ? 'pause' : 'play')
    // Optimistic UI update
    setPlaying(!isPlaying)
  })

  document.getElementById('btn-next').addEventListener('click', (e) => {
    e.stopPropagation()
    ipcRenderer.send('media-control', 'next')
  })

  document.getElementById('btn-prev').addEventListener('click', (e) => {
    e.stopPropagation()
    ipcRenderer.send('media-control', 'previous')
  })

  document.getElementById('btn-shuffle').addEventListener('click', () => {
    document.getElementById('btn-shuffle').classList.toggle('active-ctrl')
  })

  // btn-like, btn-volume, btn-cast, btn-more — cosmetic only for now
  document.getElementById('btn-like').addEventListener('click', (e) => {
    e.stopPropagation()
    document.getElementById('btn-like').classList.toggle('active-ctrl')
  })

  // ── Launcher input ─────────────────────────────────────────────────────────
  // Click wrapper — expand window and request keyboard focus
  document.getElementById('launcher-wrap').addEventListener('click', () => {
    if (sugExpanded) return
    sugExpanded = true
    
    // Perfectly align dropdown under the text input
    const rect = document.getElementById('launcher-wrap').getBoundingClientRect()
    suggestions.style.left = (rect.left + rect.width / 2) + 'px'
    
    ipcRenderer.send('expand-launcher')
    // focus() fires after win.focus() lands (~40 ms)
    setTimeout(() => launcherInput.focus(), 40)
  })

  // Live search: debounce so we don’t spawn a PS process per keystroke
  launcherInput.addEventListener('input', () => {
    if (sugDebounce) clearTimeout(sugDebounce)
    sugDebounce = setTimeout(async () => {
      const q = launcherInput.value.trim()
      sugResults = q ? await ipcRenderer.invoke('search-apps', q) : []
      sugSelIdx  = 0   // always start at first item
      renderSuggestions(q)
    }, 90)
  })

  // Keyboard navigation
  launcherInput.addEventListener('keydown', async (e) => {
    const q     = launcherInput.value.trim()
    const total = sugResults.length + (q ? 1 : 0)

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      sugSelIdx = (sugSelIdx + 1) % Math.max(total, 1)
      renderSuggestions(q)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      sugSelIdx = (sugSelIdx - 1 + Math.max(total, 1)) % Math.max(total, 1)
      renderSuggestions(q)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!q && sugResults.length === 0) { closeLauncher(); return }
      if (sugSelIdx >= sugResults.length) {
        openWebSearch(q)   // web row selected (or no apps found)
      } else if (sugResults.length > 0) {
        await launchByIdx(sugSelIdx)
      } else {
        openWebSearch(q)
      }
    } else if (e.key === 'Escape') {
      closeLauncher()
    }
  })

  // Blur — fires when user clicks fully outside the app
  launcherInput.addEventListener('blur', () => {
    // Slight delay lets mousedown on suggestion items fire first
    setTimeout(() => {
      if (!launcherInput.matches(':focus')) closeLauncher()
    }, 120)
  })

  // ── ARIA input ─────────────────────────────────────────────────────────────
  async function sendAriaQuery () {
    const text = ariaInput.value.trim()
    if (!text) { 
      if (ariaHistory.length > 0) {
        // Just reopen if there's history
        ariaExpanded = true
        ariaExpandedEl.style.display = 'block'
        renderAriaResponse()
        ipcRenderer.send('expand-aria')
      } else {
        closeAria()
      }
      return 
    }

    // Align and open hatch for response
    ariaExpanded = true
    const rect = document.getElementById('aria-wrap').getBoundingClientRect()
    ariaExpandedEl.style.left = (rect.left + rect.width / 2) + 'px'
    ariaExpandedEl.style.display = 'block'
    ariaResponseEl.style.display = 'flex'

    // Lock input while thinking
    ariaInput.value       = ''
    ariaInput.readOnly    = true
    ariaInput.placeholder = 'Thinking…'

    ariaHistory.push({ role: 'user', content: text })
    renderAriaResponse()

    const botMsg = document.createElement('div')
    botMsg.className = 'msg-bot'
    botMsg.textContent = 'Thinking...'
    ariaResponseEl.appendChild(botMsg)
    ariaResponseEl.scrollTop = ariaResponseEl.scrollHeight

    ipcRenderer.send('expand-aria') // Opens hatch, window auto-resizes via ResizeObserver

    const res = await ipcRenderer.invoke('aria-query', ariaHistory)

    // Unlock input
    ariaInput.readOnly    = false
    ariaInput.placeholder = 'Follow-up…'

    if (res.success && res.response) {
      botMsg.textContent = res.response
      ariaHistory.push({ role: 'assistant', content: res.response })
      saveAriaConvo()
    } else {
      botMsg.textContent = res.error || 'No response.'
    }
    
    ariaResponseEl.scrollTop = ariaResponseEl.scrollHeight
    document.getElementById('aria-exp-hint').textContent = 'esc close'

    // Explicitly restore OS-level focus to ensure the window accepts keyboard input
    ipcRenderer.send('set-focusable', true)
    setTimeout(() => ariaInput.focus(), 40)
  }

  // Click on the aria row requests focus
  document.getElementById('aria-wrap').addEventListener('click', (e) => {
    // If user clicked action buttons, don't trigger default
    if (e.target.closest('#aria-actions') || e.target.closest('#aria-settings-btn')) return

    ipcRenderer.send('set-focusable', true)
    setTimeout(() => {
      ariaInput.focus()
      if (ariaHistory.length > 0) {
        ariaExpanded = true
        ariaExpandedEl.style.display = 'block'
        renderAriaResponse()
        ipcRenderer.send('expand-aria')
      }
    }, 40)
  })

  document.getElementById('aria-history-btn').addEventListener('click', (e) => {
    e.stopPropagation()
    ariaExpanded = true
    ariaExpandedEl.style.display = 'block'
    renderAriaHistoryList()
    ipcRenderer.send('expand-aria')
  })

  document.getElementById('aria-clear-btn').addEventListener('click', (e) => {
    e.stopPropagation()
    newAriaConversation()
  })

  // Keyboard handling on the main top-bar input
  ariaInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter')  { e.preventDefault(); await sendAriaQuery() }
    else if (e.key === 'Escape') { closeAria() }
  })
}


// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// IPC — messages from main
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// bar-show / bar-hide were used by the old CSS-transition approach.
// Window animation is now driven by win.setPosition() in main — these are no-ops.

ipcRenderer.on('set-mode', (_, mode) => {
  currentMode = mode
})

// Main tells us to clear the launcher/aria panels (window collapsed externally)
ipcRenderer.on('clear-launcher', () => {
  // Reset launcher
  sugExpanded = false
  sugResults  = []
  suggestions.style.display = 'none'
  suggestions.innerHTML     = ''
  launcherInput.value       = ''
  
  // Hide ARIA panel but PERSIST history in memory
  ariaExpanded = false
  if (ariaExpandedEl) ariaExpandedEl.style.display = 'none'
  if (ariaHistoryList) ariaHistoryList.style.display = 'none'
  
  ariaInput.placeholder = ariaHistory.length > 0 ? 'Follow-up…' : 'Ask ARIA…'
  ariaInput.readOnly = false
})



ipcRenderer.on('sections-update', (_, secs) => {
  enabledSections = secs
  // Rebuild dot visibility based on enabled sections
  allDots.forEach((d, i) => {
    d.style.display = secs.includes(i) ? 'block' : 'none'
  })
  if (!secs.includes(currentSection)) switchSection(secs[0] ?? 0)
})

ipcRenderer.on('media-update', (_, data) => {
  updateMedia(data)
})

ipcRenderer.on('stats-update', (_, data) => {
  updateStats(data)
})

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Media state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function updateMedia (data) {
  const title  = data.title  || 'Nothing playing'
  const artist = data.artist || ''
  const album  = data.album  || ''

  const subline = artist
    ? (album ? `${album} · ${artist}` : artist)
    : (data.available ? 'Unknown' : '—')

  // Left zone
  mediaTitle.textContent = title
  mediaSub.textContent   = subline

  // Section 0 extended
  s0Title.textContent = title
  s0Sub.textContent   = subline

  // Play/Pause icon
  setPlaying(data.isPlaying)

  // Progress bar
  if (data.durationMs > 0) {
    const pct = Math.min(100, Math.max(0, (data.progressMs / data.durationMs) * 100))
    mediaProgressBar.style.width = `${pct}%`
  } else {
    mediaProgressBar.style.width = '0%'
  }

  // Album art
  if (data.albumArt) {
    albumArt.src = `data:image/jpeg;base64,${data.albumArt}`
    albumArt.classList.add('loaded')
    albumPlaceholder.classList.add('hidden')
  } else {
    albumArt.classList.remove('loaded')
    albumPlaceholder.classList.remove('hidden')
  }
}

function setPlaying (playing) {
  isPlaying = playing
  iconPlay.style.display  = playing ? 'none'  : 'block'
  iconPause.style.display = playing ? 'block' : 'none'
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Stats
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function updateStats (data) {
  cpuBar.style.width = `${data.cpu}%`
  cpuVal.textContent = `${data.cpu}%`

  gpuBar.style.width = `${data.gpu}%`
  gpuVal.textContent = `${data.gpu}%`

  if (data.ram) {
    ramBar.style.width = `${data.ram.percent}%`
    ramVal.textContent = `${data.ram.used} GB`
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Clock
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const DAYS   = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function tickClock () {
  const now = new Date()
  const hh  = String(now.getHours()).padStart(2, '0')
  const mm  = String(now.getMinutes()).padStart(2, '0')
  clockTime.textContent = `${hh}:${mm}`
  clockDay.textContent  = DAYS[now.getDay()]
  clockDate.textContent = `${MONTHS[now.getMonth()]} ${now.getDate()}`
}

function startClock () {
  tickClock()
  // Align to next full second for accuracy
  const msToNext = 1000 - (Date.now() % 1000)
  setTimeout(() => { tickClock(); setInterval(tickClock, 1000) }, msToNext)
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Toast
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function showToast (message, duration = 3000) {
  if (toastTimer) clearTimeout(toastTimer)
  toast.textContent = message
  toast.classList.add('show')
  toastTimer = setTimeout(() => {
    toast.classList.remove('show')
    toastTimer = null
  }, duration)
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Boot
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
init()
