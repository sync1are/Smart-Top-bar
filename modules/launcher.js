'use strict'

/**
 * modules/launcher.js
 * Scans Windows Start Menu for .lnk shortcuts, caches them, then
 * fuzzy-searches with fuzzysort on query and launches with shell.openPath.
 * Falls back to default browser web search.
 */

const { shell }  = require('electron')
const path       = require('path')
const fs         = require('fs')
const fuzzysort  = require('fuzzysort')

const SCAN_ROOTS = [
  process.env.APPDATA
    ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
    : null,
  'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs',
].filter(Boolean)

let cache = []

// ── Cache builder ─────────────────────────────────────────────────────────────
function scanDir (dir, acc) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) }
  catch { return }

  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      scanDir(full, acc)
    } else if (e.name.endsWith('.lnk') || e.name.endsWith('.exe')) {
      acc.push({
        name:    path.basename(e.name, path.extname(e.name)),
        nameLow: path.basename(e.name, path.extname(e.name)).toLowerCase(),
        path:    full,
      })
    }
  }
}

function buildCache () {
  cache = []
  for (const root of SCAN_ROOTS) scanDir(root, cache)
  console.log(`[launcher] cached ${cache.length} apps`)
}

// ── Search (live suggestions) ─────────────────────────────────────────────────
function search (query) {
  const q = query.trim()
  if (!q) return []

  const lower = q.toLowerCase()
  const seen  = new Set()
  const out   = []

  // 1. Exact prefix matches first (highest relevance)
  for (const a of cache) {
    if (a.nameLow.startsWith(lower)) {
      seen.add(a.path)
      out.push({ name: a.name, path: a.path })
      if (out.length >= 5) return out
    }
  }

  // 2. Fuzzy matches to fill remaining slots
  const fuzzy = fuzzysort.go(q, cache, { key: 'name', limit: 10, threshold: -5000 })
  for (const r of fuzzy) {
    if (!seen.has(r.obj.path)) {
      seen.add(r.obj.path)
      out.push({ name: r.obj.name, path: r.obj.path })
      if (out.length >= 5) break
    }
  }

  return out
}

module.exports = { buildCache, launch, search }

async function launch (query) {
  const q = query.trim()
  if (!q) return { success: false, message: 'Empty query' }

  // 1. Exact prefix match (fast path)
  const lower = q.toLowerCase()
  const exact = cache.find(a => a.nameLow.startsWith(lower))
  if (exact) {
    const err = await shell.openPath(exact.path)
    if (!err) return { success: true, message: `Launched ${exact.name}` }
  }

  // 2. Fuzzy match
  const results = fuzzysort.go(q, cache, { key: 'name', limit: 1, threshold: -5000 })
  if (results.length > 0) {
    const app = results[0].obj
    const err = await shell.openPath(app.path)
    if (!err) return { success: true, message: `Launched ${app.name}` }
  }

  // 3. Web search fallback
  const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`
  shell.openExternal(url)
  return { success: true, message: `Searching "${q}"…` }
}

