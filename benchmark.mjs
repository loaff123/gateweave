// Synthetic K-weighted block traces isolate gating from PCM and filter errors.
// The distributions deliberately overrepresent gate crossings. No field rates.
import assert from 'node:assert/strict'
import os from 'node:os'
import { solve } from './core.mjs'

const seed = 620731
const low = -3600, high = 6000
const energy = lu => 10 ** ((lu + 0.691) / 10)
const silenceGate = energy(-70)

function input(id) {
  let state = (seed + Math.imul(id, 2654435761)) >>> 0
  function draw(a, b) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return a + (b - a) * state / 4294967296
  }
  const group = ['ordinary', 'quiet', 'threshold', 'stress'][Math.floor(id / 120)]
  const target = Math.floor(draw(-31, -20))
  const tolerance = Math.floor(draw(1, 51)) / 100
  const ceiling = -Math.floor(draw(1, 7))
  let levels, peak
  if (group === 'threshold') {
    // Near g, a quiet tail enters the first gate. This lowers the second
    // threshold just enough to admit the middle block, changing the mean.
    const g = draw(14, 48)
    const top = target - g + draw(1.1, 1.7)
    levels = [top, top - draw(13.5, 14.5)]
    for (let j = 0; j < 8; j++) levels.push(-70 - g + draw(-0.08, 0.08))
    peak = top + draw(6, 11)
  } else {
    const top = group === 'quiet' ? draw(-76, -57) : draw(-35, -13)
    levels = [top]
    const n = group === 'stress' ? 100000 : Math.floor(draw(12, 73))
    for (let j = 1; j < n; j++) levels.push(top - draw(0, j % 3 ? 21 : 93))
    peak = Math.min(-0.031, top + draw(5, group === 'ordinary' ? 29 : 16))
  }
  return { group, args: [levels.map(energy), peak, target, tolerance, ceiling] }
}

// Direct two-pass meter at a single gain. Scale each block in its original
// order, with no sorting, cached prefix sums, or shared production helpers.
function meter(blocks, tick) {
  const factor = 10 ** (tick / 1000)
  let total = 0, count = 0
  for (const block of blocks) {
    const p = block * factor
    if (p > silenceGate) { total += p; count++ }
  }
  if (!count) return null
  const threshold = total / count / 10
  total = count = 0
  for (const block of blocks) {
    const p = block * factor
    if (p > silenceGate && p > threshold) { total += p; count++ }
  }
  return 10 * Math.log10(total / count) - 0.691
}

function once(blocks, peak, target, tolerance, ceiling) {
  const start = meter(blocks, 0)
  const cap = Math.min(high, Math.floor((ceiling - peak) * 100))
  if (start === null || cap < low) return null
  return Math.min(cap, Math.max(low, Math.round((target - start) * 100)))
}

function oracle(blocks, peak, target, tolerance, ceiling) {
  const windows = []
  let open = false
  for (let t = low; t <= high; t++) {
    const lu = meter(blocks, t)
    const ok = lu !== null && Math.abs(lu - target) <= tolerance && peak + t / 100 <= ceiling
    if (ok) {
      if (!open) windows.push([t, t])
      else windows.at(-1)[1] = t
    }
    open = ok
  }
  return windows
}

const includes = (windows, tick) => tick !== null && windows.some(([a, b]) => a <= tick && tick <= b)
function verify(answer, windows, one) {
  assert.deepEqual(answer.windows, windows)
  assert.equal(answer.one, one)
  if (!windows.length) assert.equal(answer.best, null)
  else assert(Number.isInteger(answer.best) && includes(windows, answer.best))
}

const started = performance.now()
const rows = [], stress = [], samples = {}, counts = {}
const totals = { once: 0, oracle: 0, solve: 0 }
const failed = []
let negative = false
for (let id = 0; id <= 360; id++) {
  const { group, args } = input(id)
  // Use ordinary packed arrays and check afterward for accidental edits.
  const original = args[0].slice()
  const time = {}
  function timed(fn, limit) {
    const start = performance.now()
    const result = fn(...args)
    const ms = performance.now() - start
    time[fn.name] = +ms.toFixed(6)
    if (group !== 'stress') totals[fn.name] += ms
    if (ms >= limit) failed.push({ id, method: fn.name, ms, limit })
    return result
  }
  const one = timed(once, 4000)
  const answer = timed(solve, group === 'stress' ? 2000 : 4000)
  assert.deepEqual(args[0], original)
  const { best, windows } = answer
  const hit = includes(windows, one)
  const row = { id, group, n: args[0].length, windows, best, one, hit, time }
  if (group === 'stress') {
    // 960.1 million block visits per pass for exhaustive gating. Recheck
    // the reported best directly here, without asserting stress completeness.
    assert.equal(answer.one, one)
    assert(Number.isInteger(best) && includes(windows, best))
    const [blocks, peak, target, tolerance, ceiling] = args
    const lu = meter(blocks, best)
    assert(lu !== null && Math.abs(lu - target) <= tolerance && peak + best / 100 <= ceiling)
    stress.push(row)
    continue
  }
  const expected = timed(oracle, 4000)
  verify(answer, expected, one)
  if (windows.length > 1 && !negative) {
    const wrong = { ...answer, windows: [[windows[0][0], windows.at(-1)[1]]] }
    assert.throws(() => verify(wrong, expected, one), assert.AssertionError)
    negative = true
  }
  const c = counts[group] ??= { cases: 0, feasible: 0, oneHit: 0, noReading: 0, missWithReading: 0, split: 0 }
  c.cases++
  if (windows.length) {
    c.feasible++
    if (windows.length > 1) c.split++
    if (hit) c.oneHit++
    else if (one === null) c.noReading++
    else c.missWithReading++
    const label = windows.length > 1 ? 'split' : one === null ? 'noReading' : hit ? 'hit' : 'missWithReading'
    samples[label] ??= { id, args }
  }
  rows.push(row)
}

const peakKiB = process.resourceUsage().maxRSS
if (peakKiB >= 256 * 1024) failed.push({ peakKiB, limitKiB: 256 * 1024 })
assert(negative && samples.missWithReading && samples.hit && samples.noReading)
const summary = {
  passed: !failed.length, failed, seed, node: process.version, platform: process.platform,
  cpu: os.cpus()[0].model, wallMs: performance.now() - started, peakKiB,
  totalMsExcludingStress: totals, counts, ticksChecked: (high - low + 1) * rows.length,
  gapErasureRejected: negative
}
console.log(JSON.stringify({ summary, samples, rows, stress }))
if (failed.length) process.exitCode = 1
