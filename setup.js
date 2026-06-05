/**
 * setup.js — TopBar first-run setup
 * Run with: node setup.js
 */
'use strict'

const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const BOLD  = '\x1b[1m'
const GREEN = '\x1b[32m'
const YELLOW = '\x1b[33m'
const RED   = '\x1b[31m'
const RESET = '\x1b[0m'

const ok   = (msg) => console.log(`${GREEN}✓${RESET} ${msg}`)
const warn = (msg) => console.log(`${YELLOW}⚠${RESET} ${msg}`)
const fail = (msg) => console.log(`${RED}✗${RESET} ${msg}`)

console.log(`\n${BOLD}TopBar Setup${RESET}\n`)
console.log(`Node  : ${process.version}`)
console.log(`OS    : ${process.platform} ${process.arch}\n`)

// ── 1. Install npm dependencies ───────────────────────────────────────────────
console.log(`${BOLD}[1/3] Installing npm dependencies…${RESET}`)
try {
  execSync('npm install', { stdio: 'inherit', cwd: __dirname })
  ok('npm install complete')
} catch (e) {
  fail('npm install failed — check your internet connection')
  process.exit(1)
}

// ── 2. Check optional native media module ─────────────────────────────────────
console.log(`\n${BOLD}[2/3] Checking Windows media control module…${RESET}`)
try {
  require('@napi-rs/windows-media-control')
  ok('@napi-rs/windows-media-control loaded — native media info enabled')
} catch (e) {
  warn('@napi-rs/windows-media-control not available (optional)')
  warn('Media info will use PowerShell/SMTC fallback (works without build tools)')
  console.log()
  console.log('  To enable native media info, install Windows build tools:')
  console.log('  → Run as Administrator: npm install --global --production windows-build-tools')
  console.log('  → Then: npm install @napi-rs/windows-media-control')
}

// ── 3. Check PowerShell availability (fallback) ───────────────────────────────
console.log(`\n${BOLD}[3/3] Checking PowerShell fallback…${RESET}`)
try {
  const ver = execSync('powershell -Command "$PSVersionTable.PSVersion.Major"', {
    encoding: 'utf8',
    timeout: 5000,
  }).trim()
  ok(`PowerShell ${ver} found — SMTC fallback available`)
} catch (e) {
  warn('PowerShell not found — media info will be unavailable')
}

// ── Done ──────────────────────────────────────────────────────────────────────
console.log(`\n${GREEN}${BOLD}Setup complete!${RESET}`)
console.log(`Run: ${BOLD}npm start${RESET}\n`)
