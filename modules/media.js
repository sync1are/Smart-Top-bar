'use strict'

/**
 * modules/media.js
 * 
 * Uses assets/get_media.py (Python GSMTC streaming service)
 * to retrieve real-time media metadata, playback state, and progress.
 */

const path       = require('path')
const { spawn, execFile } = require('child_process')

const SCRIPT_GET_PYTHON = path.join(__dirname, '..', 'assets', 'get_media.py')
const SCRIPT_CTRL       = path.join(__dirname, '..', 'assets', 'smtc_control.ps1')
const PS_EXE            = 'powershell.exe'
const PS_ARGS           = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass']

const EMPTY_STATE = {
  title:    '',
  artist:   '',
  album:    '',
  albumArt: null,
  isPlaying: false,
  available: false,
  progressMs: 0,
  durationMs: 0,
}

// ── PowerShell helpers (for controls) ────────────────────────────────────────
function psRun (scriptPath, args = []) {
  return new Promise((resolve) => {
    execFile(PS_EXE, [...PS_ARGS, '-File', scriptPath, ...args], { timeout: 4000 }, (err, stdout) => {
      if (err) return resolve(null)
      resolve(stdout.trim())
    })
  })
}

// ── Normalise raw state ───────────────────────────────────────────────────────
function normalise (raw) {
  if (!raw) return EMPTY_STATE
  return {
    title:     raw.title      || (raw.isPlaying ? 'Unknown' : 'Nothing playing'),
    artist:    raw.artist     || '',
    album:     raw.album      || '',
    albumArt:  raw.albumArt   || null,
    isPlaying: !!raw.isPlaying,
    available: !!raw.title,
    progressMs: raw.progressMs || 0,
    durationMs: raw.durationMs || 0,
  }
}

// ── Python Service Management ────────────────────────────────────────────────
let pyProcess = null
let lastJSON  = ''

function start (callback) {
  if (pyProcess) stop()

  const spawnService = () => {
    // Note: ensure 'python' is in PATH. On some systems it might be 'python3'
    pyProcess = spawn('python', [SCRIPT_GET_PYTHON])

    pyProcess.stdout.on('data', (data) => {
      const lines = data.toString().split('\n')
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const raw = JSON.parse(line)
          const state = normalise(raw)
          const json = JSON.stringify(state)
          
          if (json !== lastJSON) {
            lastJSON = json
            callback(state)
          }
        } catch (e) {
          // Ignore partial or malformed JSON
        }
      }
    })

    pyProcess.stderr.on('data', (data) => {
      console.error(`[media-py] stderr: ${data}`)
    })

    pyProcess.on('close', (code) => {
      console.log(`[media-py] process exited with code ${code}`)
      pyProcess = null
      // Auto-restart after a short delay if it wasn't intentionally stopped
      if (lastJSON !== 'STOPPED') {
        setTimeout(spawnService, 2000)
      }
    })
  }

  spawnService()
}

function stop () {
  if (pyProcess) {
    lastJSON = 'STOPPED'
    pyProcess.kill()
    pyProcess = null
  }
}

// ── Controls via PowerShell SendInput ────────────────────────────────────────
function control (action) {
  psRun(SCRIPT_CTRL, [action]).catch(() => {})
}

module.exports = { start, stop, control }
