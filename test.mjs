import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {analyse,render,demo,wav,MAX} from './audio.mjs'
import {solve,inspect,power,response,LOW,fits,csv} from './core.mjs'

const bytes=demo()
const a=analyse(bytes)
const r=solve(a.blocks,a.peak)
test('three actual windows and one-pass failure',()=>{
  assert.deepEqual(r.windows,[[4159,4198],[4203,4210],[4226,4265]])
  assert.equal(r.count,88)
  assert.equal(r.best,4245)
  assert.equal(r.one,3965)
  assert(r.baseline.lufs < -25 && r.input.kept===10 && r.chosen.kept===20)
  assert.equal(csv(r).split('\n')[1],'41.59,41.98,40')
  assert.throws(()=>render(bytes,4200,r))
})
test('second analysis of exported bytes for all 88 choices',()=>{
  for(const [a,b] of r.windows)for(let i=a;i<=b;i++){
    const {out}=render(bytes,i,r)
    const {blocks,peak}=analyse(out)
    assert(fits(inspect(blocks,peak),-23,.2,-1))
  }
})
test('best is the first minimum over the admissible grid',()=>{
  const values=response(a.blocks)
  let best=null, d=Infinity
  for(let t=LOW;t<=r.cap;t++){
    const v=values[t-LOW]
    if(v!==null && Math.abs(v+23)<d){d=Math.abs(v+23);best=t}
  }
  assert.equal(best,r.best)
})
test('strict absolute and relative equality, both exclude',()=>{
  assert.equal(inspect([power(-70)],-65).lufs,null)
  // mean 10 and threshold 1
  assert.equal(inspect([19,1],0).kept,1)
  assert.equal(inspect([19,1.001],0).kept,2)
})
test('no reading at unity does not imply no match',()=>{
  const s=solve([power(-76)],-70)
  assert.equal(s.one,null)
  assert.equal(s.best,5300)
  assert.deepEqual(s.windows,[[5280,5320]])
})
test('peak cap can remove every match or just the last tick',()=>{
  assert.equal(solve([power(-25)],-.2).best,null)
  assert.deepEqual(solve([power(-25)],-3.19).windows,[[180,219]])
})
test('silence has no finite reading',()=>{
  const {blocks,peak}=analyse(wav(19200,1,()=>0))
  const s=solve(blocks,peak)
  assert.equal(s.closest,null)
  assert.equal(s.input.lufs,null)
  assert.equal(s.count,0)
  assert.throws(()=>render(bytes,null,s))
})
test('one sample short, bad sizes, wrong format, NaN and truncated RIFF rejected',()=>{
  assert.throws(()=>analyse(wav(19199,1,()=>0)))
  assert.throws(()=>analyse(bytes.slice(0,-1)))
  for(const [i,v] of [[4,12],[20,5],[24,44100],[36,401],[54,100],[58,0x7fc00000]]){
    const b=bytes.slice()
    new DataView(b.buffer).setUint32(i,v,true)
    assert.throws(()=>analyse(b))
  }
  assert.notEqual(spawnSync('node',['cli.mjs','-'],{input:bytes.slice(0,-9)}).status,0)
})
test('valid classic and extensible WAV agree, incompatible GUID or channel mask rejected',()=>{
  const ex=new Uint8Array(bytes.length+22)
  ex.set(bytes.slice(0,38))
  ex.set(bytes.slice(38),60)
  const v=new DataView(ex.buffer)
  v.setUint32(4,ex.length-8,true)
  v.setUint32(16,40,true)
  v.setUint16(20,65534,true)
  v.setUint16(36,22,true)
  ex.set([32,0,4,0,0,0,3,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113],38)
  assert.deepEqual(analyse(ex),a)
  ex[40]=8
  assert.throws(()=>analyse(ex))
  ex[40]=4
  ex[55]=0
  assert.throws(()=>analyse(ex))
})
test('last partial hop ignored by loudness, preserved by peak and stereo sum',()=>{
  const full=analyse(wav(19200,1,i=>i%2?.1:-.1))
  const pair=analyse(wav(19300,2,i=>i>=38400?.9:((i>>1)%2?.1:-.1)))
  assert.equal(pair.blocks.length,1)
  assert(Math.abs(pair.blocks[0]-full.blocks[0]*2)<1e-10)
  assert(pair.peak>-.92)
})
test('float32 rounding at the peak cap blocked, adjacent tick passes',()=>{
  const b=demo(1)
  new DataView(b.buffer).setFloat32(58,1,true)
  const {blocks,peak}=analyse(b)
  const s=solve(blocks,peak,-29,.2,-4)
  assert.equal(s.best,-400)
  assert.throws(()=>render(b,s.best,s),/recheck/)
  assert(render(b,-401,s).meter.peak<-4)
})
test('reject invalid or sparse traces and limits',()=>{
  for(const x of [[],Array(3),[NaN],[-1],[Infinity]])assert.throws(()=>solve(x,-10))
  for(const args of [[NaN],[-24,0],[-23,.1,1]])assert.throws(()=>solve([1],-10,...args))
})
test('stdin and demo identical, no overwrite',()=>{
  const run=(...args)=>execFileSync('node',['cli.mjs',...args],args[0]==='-'?{input:bytes}:{})
  assert.deepEqual(run('-'),run('demo'))
  assert.equal(run('-','--csv').toString(),csv(r))
  const attempt=spawnSync('node',['cli.mjs','-','--out','.','4244'],{input:bytes})
  assert.match(String(attempt.stderr),/EEXIST/)
})
test('three minutes of stereo float round trip in memory',()=>{
  const b=wav(48000*180,2,i=>i%4<2?.08:-.08)
  assert(b.length<=MAX)
  const data=analyse(b)
  assert.equal(data.blocks.length,1797)
  const s=solve(data.blocks,data.peak)
  assert.equal(render(b,s.best,s).out.length,b.length)
})
