// Ticks are hundredths of a dB. Energies are summed K-weighted channel powers.
export const LOW = -3600, HIGH = 6000
export const loudness = p => p > 0 ? -0.691 + 10 * Math.log10(p) : null
export const power = l => 10 ** ((l + 0.691) / 10)
const floor = g => power(-70 - g)
const inside = (x,a,b) => Number.isFinite(x) && x >= a && x <= b

function sweep(blocks) {
  const sorted = Float64Array.from(blocks).sort().reverse()
  // Both frontiers move only forward with increasing gain. Adding weaker
  // blocks cannot increase the unscaled mean or the relative threshold.
  let a = 0, b = 0, total = 0, kept = 0
  return tick => {
    const gain = tick/100, threshold = floor(gain)
    while (a < sorted.length && sorted[a] > threshold) total += sorted[a++]
    const relative = a ? total/a/10 : Infinity
    while (b < a && sorted[b] > relative) kept += sorted[b++]
    return {lufs:b ? loudness(kept/b)+gain : null, absolute:a, kept:b,
      gate:a ? Math.max(-70,loudness(relative)+gain) : -70}
  }
}

export function inspect(blocks, peak, tick=0) {
  return {...sweep(blocks)(tick), peak:peak+tick/100, blocks:blocks.length}
}

export function fits(r,target,tolerance,ceiling) {
  return r.lufs !== null && Math.abs(r.lufs-target) <= tolerance+1e-10 &&
    r.peak <= ceiling+1e-10
}

export function solve(blocks, peak, target=-23, tolerance=0.2, ceiling=-1) {
  if (!inside(target,-40,-12) || !inside(tolerance,0.01,2) || !inside(ceiling,-12,0))
    throw Error('Check target, tolerance and peak limits')
  if (!(Array.isArray(blocks) || blocks instanceof Float64Array) ||
      !blocks.length || blocks.length>1000000 ||
      !(Number.isFinite(peak) || peak===-Infinity))
    throw Error('Invalid power trace')
  for(const x of blocks) if(!inside(x,0,1e6)) throw Error("Invalid power trace")
  const read=sweep(blocks), windows=[], input=inspect(blocks,peak)
  const cap=Math.min(HIGH,Math.floor((ceiling-peak)*100+1e-8))
  const one=input.lufs===null || cap<LOW ? null :
    Math.max(LOW,Math.min(cap,Math.round(100*(target-input.lufs))))
  let best=null, closest=null, error=Infinity, count=0
  for(let t=LOW;t<=cap;t++){
    const {lufs}=read(t)
    if(lufs===null) continue
    const d=Math.abs(lufs-target)
    if(d<error){ closest=t; error=d }
    if(d>tolerance+1e-10) continue
    if(windows.at(-1)?.[1]===t-1) windows.at(-1)[1]=t
    else windows.push([t,t])
    count++
  }
  if(count) best=closest
  const at=t=>t===null ? null : inspect(blocks,peak,t)
  return {target,tolerance,ceiling,input,cap,windows,count,best,closest,one,
    chosen:at(best),baseline:at(one),nearest:at(closest)}
}

export function csv(report) {
  return ['first_gain_db,last_gain_db,ticks', ...report.windows.map(([a,b]) =>
    [(a/100).toFixed(2),(b/100).toFixed(2),b-a+1].join(','))].join('\n')+'\n'
}

// Keep every grid reading for the curve, including peak-unsafe points.
export function response(blocks) {
  const read=sweep(blocks)
  return Array.from({length:HIGH-LOW+1},(_,i)=>read(LOW+i).lufs)
}
