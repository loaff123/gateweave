import {inspect, fits} from './core.mjs'
export const MAX = 70*1024*1024
const rate=48000, hop=4800
const tag=(v,i)=>String.fromCharCode(...[0,1,2,3].map(k=>v.getUint8(i+k)))
function check(ok, message='Malformed WAV') {if(!ok) throw Error(message)}

function parse(bytes) {
  check(bytes.length<=MAX && bytes.length>=44,'Expected 44 bytes to 70 MiB')
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const u=i=>v.getUint32(i,true), w=i=>v.getUint16(i,true)
  check(tag(v,0)==='RIFF' && u(4)===bytes.length-8 && tag(v,8)==='WAVE')
  let fmt, start, length
  for(let i=12;i<bytes.length;) {
    check(i+8<=bytes.length)
    const id=tag(v,i), n=u(i+4)
    i+=8
    check(i+n+(n%2)<=bytes.length)
    if(id==='fmt '){
      check(!fmt && (n===16 || (n>=18 && w(i+16)===n-18)))
      fmt=i
    }
    if(id==='data'){
      check(fmt && !start)
      start=i
      length=n
    }
    i+=n+n%2
  }
  check(fmt && start)
  const channels=w(fmt+2), bits=w(fmt+14), stride=bits/8*channels
  let format=w(fmt)
  if(format===65534){
    check(u(fmt-4)===40 && w(fmt+18)===bits,'Unsupported valid bits')
    const mask=u(fmt+20)
    check(mask===0 || mask===(channels===1?4:3),'Unsupported channel layout')
    format=u(fmt+24)
    check(u(fmt+28)===0x00100000 && u(fmt+32)===0xaa000080 &&
      u(fmt+36)===0x719b3800,'Unsupported subtype')
  }
  check((channels===1 || channels===2) && u(fmt+4)===rate &&
    ((format===1 && [16,24,32].includes(bits)) || (format===3 && bits===32)),
    'Use 48 kHz mono/stereo PCM16/24/32 or IEEE float32')
  check(w(fmt+12)===stride && u(fmt+8)===rate*stride && length%stride===0)
  const frames=length/stride
  check(frames>=4*hop && frames<=rate*180,'Duration must be 0.4 to 180 seconds')
  function sample(i) {
    const j=start+i*(bits/8)
    if(format===3) return v.getFloat32(j,true)
    if(bits===16) return v.getInt16(j,true)/32768
    if(bits===24) return ((v.getInt16(j+1,true)<<8)|v.getUint8(j))/8388608
    return v.getInt32(j,true)/2147483648
  }
  return {frames,channels,bits,format,sample}
}

// ITU-R BS.1770-5 Annex 1, 48 kHz. Carry filter history across hops.
export function analyse(bytes) {
  const {frames,channels,bits,format,sample}=parse(bytes)
  const sums=new Float64Array(Math.floor(frames/hop)), blocks=[]
  let max=0
  for(let c=0;c<channels;c++){
    let x1=0,x2=0,y1=0,y2=0,z1=0,z2=0, sum=0
    for(let i=0;i<frames;i++){
      const x=sample(i*channels+c)
      if(!(Math.abs(x)<=16)) throw Error('Non-finite sample or amplitude above 16')
      max=Math.max(max,Math.abs(x))
      const y=1.53512485958697*x-2.69169618940638*x1+1.19839281085285*x2+
        1.69065929318241*y1-0.73248077421585*y2
      const z=y-2*y1+y2+1.99004745483398*z1-0.99007225036621*z2
      x2=x1; x1=x; y2=y1; y1=y; z2=z1; z1=z
      sum+=z*z
      if((i+1)%hop===0){ sums[(i+1)/hop-1]+=sum; sum=0 }
    }
  }
  for(let i=3;i<sums.length;i++) blocks.push((sums[i]+sums[i-1]+sums[i-2]+sums[i-3])/(4*hop))
  return {frames,channels,bits,format,blocks,peak:20*Math.log10(max)}
}

// Rebuild a float WAV, dropping metadata. Include extension size and fact.
export function wav(frames,channels,sample){
  const n=frames*channels, bytes=new Uint8Array(58+n*4), v=new DataView(bytes.buffer)
  let j=0
  function str(s){for(const ch of s) bytes[j++]=ch.charCodeAt(0)}
  function w(x){v.setUint16(j,x,true); j+=2}
  function u(x){v.setUint32(j,x,true); j+=4}
  str('RIFF');u(bytes.length-8);str('WAVE');str('fmt ');u(18);w(3);w(channels)
  u(rate);u(rate*channels*4);w(channels*4);w(32);w(0)
  str('fact');u(4);u(frames);str('data');u(n*4)
  for(let i=0;i<n;i++) v.setFloat32(j+i*4,sample(i),true)
  return bytes
}

export function render(bytes,tick,report){
  check(Number.isInteger(tick) && report.windows.some(([a,b])=>tick>=a && tick<=b),'No feasible gain selected')
  const {frames,channels,sample}=parse(bytes)
  const scale=10**(tick/2000)
  const out=wav(frames,channels,i=>sample(i)*scale)
  const result=analyse(out), meter=inspect(result.blocks,result.peak)
  check(fits(meter,report.target,report.tolerance,report.ceiling),'Float recheck failed. Choose another tick.')
  return {out,meter}
}

// Deterministic calibration noise, no recordings.
export function demo(mode=0){
  let seed=51
  const levels=[[-62,-75,-112.1],[-22,-31,-55],[-92,-92,-92]][mode]
  const amp=levels.map(x=>10**((x+1.65)/20))
  return wav(rate*9,1,i=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return (seed/2147483648-1)*amp[i<rate?0:i<2*rate?1:2]
  })
}
