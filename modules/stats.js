'use strict'

/**
 * modules/stats.js
 * Polls CPU, GPU and RAM every 3 s via systeminformation.
 * Sends results via the callback supplied by main.js.
 */

const si = require('systeminformation')

let pollInterval = null

async function poll (callback) {
  try {
    const [load, mem, gfx] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.graphics(),
    ])

    const gpuCtrl = gfx.controllers.find(c => c.utilizationGpu != null) || gfx.controllers[0]
    const gpu     = gpuCtrl ? Math.round(gpuCtrl.utilizationGpu ?? 0) : 0

    callback({
      cpu: Math.round(load.currentLoad),
      gpu,
      ram: {
        used:    (mem.used  / 1_073_741_824).toFixed(1),
        total:   (mem.total / 1_073_741_824).toFixed(1),
        percent: Math.round((mem.used / mem.total) * 100),
      },
    })
  } catch (e) {
    // silently skip failed polls
    console.warn('[stats] poll error:', e.message)
  }
}

function start (callback) {
  poll(callback)                                   // immediate first hit
  pollInterval = setInterval(() => poll(callback), 3000)
}

function stop () {
  if (pollInterval) { clearInterval(pollInterval); pollInterval = null }
}

module.exports = { start, stop }
