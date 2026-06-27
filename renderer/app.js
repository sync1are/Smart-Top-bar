/* global require */
'use strict'

const { ipcRenderer } = require('electron')

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// State
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let currentSection  = 0
let currentMode     = 'autohide'
let enabledSections = [0, 1, 2, 3]
let isPlaying       = false
let scrollCooldown  = false
let toastTimer      = null

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Mouse Pass-Through Logic for empty spaces
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
window._overSolid = true;

document.addEventListener('mousemove', (e) => {
  const overSolid = e.target.closest('#bar, #suggestions, #toast') !== null;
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


// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Window Auto-Resizing
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const sizeObserver = new ResizeObserver(() => {
  let neededHeight = 40; // BAR_H

  if (suggestions && suggestions.style.display !== 'none') {
    const rect = suggestions.getBoundingClientRect();
    if (rect.bottom > neededHeight) neededHeight = rect.bottom + 15;
  }



  ipcRenderer.send('resize-window', Math.ceil(neededHeight));
});

if (suggestions) sizeObserver.observe(suggestions);


const centerZone       = document.getElementById('center-zone')
const allSections      = document.querySelectorAll('.section')
const allDots          = document.querySelectorAll('.dot')
const albumArt         = document.getElementById('album-art')
const albumPlaceholder = document.getElementById('album-placeholder')
const mediaTitle       = document.getElementById('media-title')
const mediaSub         = document.getElementById('media-sub')
const lyricsActive     = document.getElementById('lyrics-active')
const clockTime        = document.getElementById('clock-time')
const clockDay         = document.getElementById('clock-day')
const clockDate        = document.getElementById('clock-date')
const barTime          = document.getElementById('bar-time')
const cpuBar           = document.getElementById('cpu-bar')
const gpuBar           = document.getElementById('gpu-bar')
const ramBar           = document.getElementById('ram-bar')
const cpuVal           = document.getElementById('cpu-val')
const gpuVal           = document.getElementById('gpu-val')
const ramVal           = document.getElementById('ram-val')
const launcherInput    = document.getElementById('launcher-input')

const iconPlay         = document.getElementById('icon-play')
const iconPause        = document.getElementById('icon-pause')
const mediaProgressBar = document.getElementById('media-progress-bar')
const mediaTimestamp   = document.getElementById('media-timestamp')
const toast            = document.getElementById('toast')

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Launcher state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let sugResults  = []    // [{name, path}] from last search
let sugSelIdx   = 0     // currently highlighted row index
let sugDebounce = null  // debounce timer for search IPC
let sugExpanded = false // true while dropdown is open

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Launcher helpers
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function sugColor (name) {
  const HUES = [210, 265, 340, 18, 155, 185, 290, 50, 170, 230]
  const code = (name.charCodeAt(0) || 0) + (name.charCodeAt(1) || 0)
  return `hsl(${HUES[code % HUES.length]}, 55%, 40%)`
}

function escHtml (s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function renderSuggestions (query) {
  const total = sugResults.length + (query ? 1 : 0)
  suggestions.innerHTML = ''

  sugResults.forEach((app, i) => {
    const el    = document.createElement('div')
    const isSel = i === sugSelIdx
    el.className = 'sug-item' + (isSel ? ' sug-sel' : '')
    el.innerHTML = [
      `<div class="sug-avatar" style="background:${sugColor(app.name)}">`,
        escHtml(app.name[0].toUpperCase()),
      `</div>`,
      `<span class="sug-name">${escHtml(app.name)}</span>`,
      `<span class="sug-hint">${isSel ? '↵ open' : ''}</span>`,
    ].join('')
    el.addEventListener('mousedown', (e) => { e.preventDefault(); launchByIdx(i) })
    el.addEventListener('mouseover', () => { sugSelIdx = i; renderSuggestions(launcherInput.value) })
    suggestions.appendChild(el)
  })

  if (query) {
    if (sugResults.length) {
      const sep = document.createElement('div'); sep.className = 'sug-sep'
      suggestions.appendChild(sep)
    }
    const webEl    = document.createElement('div')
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
  sugExpanded = false
  sugResults  = []
  suggestions.style.display = 'none'
  suggestions.innerHTML = ''
  launcherInput.value = ''
  launcherInput.blur()
  ipcRenderer.send('collapse-launcher')
  ipcRenderer.send('set-focusable', false)
}


// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Initialise
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
async function init () {
  const cfg = await ipcRenderer.invoke('get-config')
  currentMode     = cfg.mode     || 'autohide'
  enabledSections = cfg.sections || [0, 1, 2, 3]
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
  if (!enabledSections.includes(idx)) idx = enabledSections[0] ?? 0
  currentSection = idx

  launcherInput.blur()

  allSections.forEach((s, i) => s.classList.toggle('active', i === idx))
  allDots.forEach((d, i)     => d.classList.toggle('active', i === idx))

  if (idx === 3) {
    ipcRenderer.send('set-focusable', false)
  } else {
    ipcRenderer.send('set-focusable', false)
  }

  if (save) ipcRenderer.send('set-section', idx)
}

function stepSection (delta) {
  ipcRenderer.send('collapse-launcher')
  const pos  = enabledSections.indexOf(currentSection)
  const next = (pos + delta + enabledSections.length) % enabledSections.length
  switchSection(enabledSections[next])
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Event binding
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function bindEvents () {
  // ── Scroll to switch sections ───────────────────────────────────────────────
  centerZone.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (scrollCooldown) return
    stepSection(e.deltaY > 0 ? 1 : -1)
    scrollCooldown = true
    setTimeout(() => { scrollCooldown = false }, 200)
  }, { passive: false })

  // ── Dot clicks ──────────────────────────────────────────────────────────────
  allDots.forEach(dot => {
    dot.addEventListener('click', () => {
      const idx = parseInt(dot.dataset.idx, 10)
      if (enabledSections.includes(idx)) switchSection(idx)
    })
  })

  // ── Media controls ──────────────────────────────────────────────────────────
  document.getElementById('btn-play').addEventListener('click', (e) => {
    e.stopPropagation()
    ipcRenderer.send('media-control', isPlaying ? 'pause' : 'play')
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

  document.getElementById('btn-like').addEventListener('click', (e) => {
    e.stopPropagation()
    document.getElementById('btn-like').classList.toggle('active-ctrl')
  })

  // ── Launcher input ──────────────────────────────────────────────────────────
  document.getElementById('launcher-wrap').addEventListener('click', () => {
    if (sugExpanded) { launcherInput.focus(); return }
    sugExpanded = true
    const rect = document.getElementById('launcher-wrap').getBoundingClientRect()
    suggestions.style.left = (rect.left + rect.width / 2) + 'px'
    ipcRenderer.send('set-focusable', true)
    ipcRenderer.send('expand-launcher')
    setTimeout(() => launcherInput.focus(), 40)
  })

  launcherInput.addEventListener('input', () => {
    if (sugDebounce) clearTimeout(sugDebounce)
    sugDebounce = setTimeout(async () => {
      const q = launcherInput.value.trim()
      sugResults = q ? await ipcRenderer.invoke('search-apps', q) : []
      sugSelIdx  = 0
      renderSuggestions(q)
    }, 90)
  })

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
      if (sugSelIdx >= sugResults.length) { openWebSearch(q) }
      else if (sugResults.length > 0) { await launchByIdx(sugSelIdx) }
      else { openWebSearch(q) }
    } else if (e.key === 'Escape') {
      closeLauncher()
    }
  })

  launcherInput.addEventListener('blur', () => {
    setTimeout(() => {
      // Only close launcher if we're still on the launcher section.
      // If the user scrolled to ARIA, currentSection is already 4 here
      // and closeLauncher's set-focusable(false) would kill ARIA typing.
      if (!launcherInput.matches(':focus') && currentSection === 3) closeLauncher()
    }, 120)
  })

}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// IPC — messages from main
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

ipcRenderer.on('set-mode', (_, mode) => {
  currentMode = mode
})

ipcRenderer.on('clear-launcher', () => {
  sugExpanded = false
  sugResults  = []
  suggestions.style.display = 'none'
  suggestions.innerHTML     = ''
  launcherInput.value       = ''
})

ipcRenderer.on('sections-update', (_, secs) => {
  enabledSections = secs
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
// Lyrics engine (LRCLIB)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
let lyricsLines    = []   // [{time: ms, text: string}] sorted ascending
let lyricsTrackId  = ''   // trackId we last fetched for
let lyricsFetching = false

function parseLRC (lrc) {
  const lines = []
  const re = /\[(\d+):(\d+(?:\.\d+)?)\](.*)/g
  let m
  while ((m = re.exec(lrc)) !== null) {
    const ms   = (parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1000
    const text = m[3].trim()
    if (text) lines.push({ time: ms, text })
  }
  return lines.sort((a, b) => a.time - b.time)
}

async function fetchLyrics (title, artist, album, durationMs) {
  try {
    const params = new URLSearchParams({
      track_name:  title,
      artist_name: artist,
      album_name:  album || '',
      duration:    Math.round(durationMs / 1000),
    })
    const res = await fetch(`https://lrclib.net/api/get?${params}`, {
      headers: { 'User-Agent': 'TopBar/1.0' }
    })
    if (!res.ok) return null
    const json = await res.json()
    return json.syncedLyrics || null
  } catch { return null }
}

let lyricFadeTimeout = null

function setLyricLine (text) {
  if (lyricsActive.textContent === text) return
  
  if (lyricFadeTimeout) clearTimeout(lyricFadeTimeout)
  
  lyricsActive.classList.add('fade-out')
  lyricFadeTimeout = setTimeout(() => {
    lyricsActive.textContent = text || ''
    lyricsActive.classList.remove('fade-out')
  }, 200) // matches CSS transition duration
}

function syncLyrics (progressMs) {
  if (!lyricsLines.length) return
  let idx = lyricsLines.length - 1
  for (let i = 0; i < lyricsLines.length; i++) {
    if (lyricsLines[i].time > progressMs) { idx = Math.max(0, i - 1); break }
  }
  setLyricLine(lyricsLines[idx].text)
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Media state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function updateMedia (data) {
  const title  = data.title  || ''
  const artist = data.artist || ''
  const album  = data.album  || ''
  const subline = artist
    ? (album ? `${album} \u00b7 ${artist}` : artist)
    : (data.available ? 'Unknown' : '\u2014')

  // Left zone mini strip (always visible)
  mediaTitle.textContent = title || 'Nothing playing'
  mediaSub.textContent   = subline

  // Play/Pause icon
  setPlaying(data.isPlaying)

  // Progress bar + timestamp
  if (data.durationMs > 0) {
    const pct = Math.min(100, Math.max(0, (data.progressMs / data.durationMs) * 100))
    mediaProgressBar.style.width = `${pct}%`
    mediaTimestamp.textContent = `${fmtMs(data.progressMs)} / ${fmtMs(data.durationMs)}`
  } else {
    mediaProgressBar.style.width = '0%'
    mediaTimestamp.textContent = '\u2014'
  }

  // Lyrics: fetch when track changes, sync on every update
  if (!title) {
    lyricsLines   = []
    lyricsTrackId = ''
    setLyricLine('No media playing')
  } else if (data.trackId !== lyricsTrackId && !lyricsFetching) {
    lyricsTrackId  = data.trackId
    lyricsLines    = []
    lyricsFetching = true
    setLyricLine('\u266a Loading lyrics\u2026')
    fetchLyrics(title, artist, album, data.durationMs).then(lrc => {
      lyricsFetching = false
      if (lrc) {
        lyricsLines = parseLRC(lrc)
        syncLyrics(data.progressMs)
      } else {
        setLyricLine(artist ? `${title} \u00b7 ${artist}` : title)
      }
    })
  } else if (lyricsLines.length) {
    syncLyrics(data.progressMs)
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
// Helpers
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function fmtMs (ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = String(totalSec % 60).padStart(2, '0')
  return `${m}:${s}`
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
  const timeStr = `${hh}:${mm}`
  clockTime.textContent = timeStr
  clockDay.textContent  = DAYS[now.getDay()]
  clockDate.textContent = `${MONTHS[now.getMonth()]} ${now.getDate()}`
  barTime.textContent   = timeStr
}

function startClock () {
  tickClock()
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
