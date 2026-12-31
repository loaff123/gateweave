"""End-to-end synthetic speech and independent metering. No recordings required."""
import json
import subprocess
from reference import ffmpeg


def run(*args, data=b''):
    return subprocess.run(args, input=data, check=True, capture_output=True, timeout=15).stdout


def main():
    text = 'The last bus leaves at six. Please check the timetable before you set out.'
    raw = run('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'flite=voice=slt:text='+text,
              '-ar', '48000', '-ac', '1', '-f', 'f32le', '-')
    script = """
      import fs from 'node:fs'
      import {demo,analyse,render,wav} from './audio.mjs'
      import {solve} from './core.mjs'
      const raw=fs.readFileSync(0), gain=Number(process.argv[1])
      const bytes=raw.length ? wav(raw.length/4,1,i=>raw.readFloatLE(i*4)*10**(gain/20)) : demo()
      const {blocks,peak}=analyse(bytes)
      const r=solve(blocks,peak)
      const tick=process.argv[2] ? Number(process.argv[2]) : r.best
      const {out,meter}=render(bytes,tick,r)
      console.error(JSON.stringify({input:r.input.lufs,first:r.baseline?.lufs??null,tick,lufs:meter.lufs,peak:meter.peak}))
      process.stdout.write(out)
    """
    rows=[]
    def compare(signal, gain, tick=None):
        command=['node','--input-type=module','-e',script,'--',str(gain)]
        if tick is not None:
            command.append(str(tick))
        result=subprocess.run(command,input=signal,check=True,capture_output=True,timeout=10)
        observed=json.loads(result.stderr)
        ref=ffmpeg(result.stdout)
        assert abs(observed['lufs']-ref['lufs'])<=.2 and abs(observed['peak']-ref['peak'])<=.1
        assert abs(ref['lufs']+23)<=.21 and ref['peak']<=-1
        rows.append(dict(source='speech' if signal else 'noise',trim=gain,reading=observed,ffmpeg=ref))
    for gain in [0,-30,-45,-50]:
        compare(raw,gain)
    report=json.loads(run('node','cli.mjs','demo'))
    for a,b in report['windows']:
        for tick in [a,(a+b)//2,b]:
            compare(b'',0,tick)
    print(json.dumps(dict(text=text,voice='flite slt',rows=rows),indent=2))


if __name__=='__main__':
    main()
