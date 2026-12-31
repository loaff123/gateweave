import fs from 'node:fs'
import {analyse,demo,render,MAX} from './audio.mjs'
import {solve,csv} from './core.mjs'
try {
  const [file='demo',...args]=process.argv.slice(2)
  const option=args.findIndex(s=>s.startsWith('--'))
  const values=option<0?args:args.slice(0,option)
  const flags=option<0?[]:args.slice(option)
  if(values.length>3 || flags.length && !((flags[0]==='--csv' && flags.length===1) ||
    (flags[0]==='--out' && (flags.length===2 || (flags.length===3 && /^-?[0-9]+$/.test(flags[2])))))) throw Error('Usage: node cli.mjs demo|-|input.wav [target [tolerance [ceiling]]] [--csv | --out new.wav [tick]]')
  function read(){
    const fd=file==='-'?0:fs.openSync(file,'r')
    const chunks=[]
    let n=0
    while(true){
      const buf=Buffer.alloc(65536), got=fs.readSync(fd,buf,0,buf.length,null)
      if(!got) return Buffer.concat(chunks,n)
      n+=got
      if(n>MAX) throw Error('File exceeds 70 MiB')
      chunks.push(buf.subarray(0,got))
    }
  }
  const bytes=file==='demo'?demo():read()
  const {blocks,peak,frames,channels,bits,format}=analyse(bytes)
  const report={frames,channels,bits,format,...solve(blocks,peak,...values.map(Number))}
  if(flags[0]==='--out'){
    report.renderTick=flags.length===3?Number(flags[2]):report.best
    const {out,meter}=render(bytes,report.renderTick,report)
    fs.writeFileSync(flags[1],out,{flag:'wx'})
    report.rendered=meter
  }
  process.stdout.write(flags[0]==='--csv'?csv(report):JSON.stringify(report,null,2)+'\n')
} catch(e){ console.error(e.message); process.exitCode=1 }
