import {solve,inspect,response,loudness,csv,LOW,HIGH,fits} from './core.mjs'
import {MAX,analyse,render,demo} from './audio.mjs'

const el=id=>document.getElementById(id)
const put=(id,value)=>el(id).textContent=value
const num=x=>Number.isFinite(x)?x.toFixed(2):'—'
const db=t=>t===null?'—':(t>0?'+':'')+num(t/100)
let zh=false, bytes, audio, report, curve, tick=0, zoom=true, pending=0, name=''
const L=(a,b)=>zh?b:a
const settings=['target','tol','limit']

function localise(){
  document.documentElement.lang=zh?'zh-CN':'en'
  const labels={
    sub:['Static gain · Integrated loudness','固定增益 · 综合响度'],lang:['简体中文','English'],
    ls:['Source · 48 kHz','音源 · 48 kHz'],load:['↑ Open WAV','↑ 载入 WAV'],
    lt:['Target · LUFS','目标 · LUFS'],lw:['Tolerance · ±LU','容差 · ±LU'],lp:['Sample max · dBFS','采样峰值上限 · dBFS'],
    reset:['Reset limits','重置参数'],timeline:['Block loudness','分块响度'],active:['Included','计入'],rel:['Below relative gate','低于相对门限'],abs:['Below −70 LUFS','低于 −70 LUFS'],
    pick:['Gain','增益'],fine:['Step 0.01 dB','步长 0.01 dB'],wav:['↓ Save checked WAV','↓ 保存复测后的 WAV'],
    response:['Gain response','增益响应'],compare:['Before and after · LUFS','调节前后 · LUFS'],
    notes:['48 kHz WAV only · mono or stereo · PCM 16/24/32 or float32 · 0.4–180 s · 70 MiB max. Processing stays in this tab. Float export removes metadata and checks both limits again. Sample peaks can miss intersample peaks. Verify true peak separately before delivery.','仅支持 48 kHz WAV，单声道或双声道，PCM 16/24/32 或浮点 32 位，0.4–180 秒，最大 70 MiB。音频仅在本页处理。浮点导出移除元数据并复测两项限制。采样峰值可能漏掉采样间峰值，交付前请另测真峰值。']
  }
  for(const [id,pair] of Object.entries(labels)) put(id,L(...pair))
  el('gain').setAttribute('aria-label',L('Gain in dB','增益 dB'))
  const old=el('scene').value || '0'
  el('scene').replaceChildren(...[L('Gate crossings','门限穿越'),L('Ordinary level','常规电平'),L('Below the gate','门限以下'),...(name?[name]:[])].map((s,i)=>new Option(s,i)))
  el('scene').value=audio?old:''
  el('scene').options[3] && (el('scene').options[3].disabled=true)
  put('help',name || L('Synthetic calibration noise · Move the gain to see which 400 ms blocks count. No audio plays.','合成校准噪声 · 拖动增益，查看哪些 400 毫秒分块计入响度。页面不播放音频。'))
}

function plot(){
  const r=inspect(audio.blocks,audio.peak,tick), g=tick/100
  const ok=fits(r,report.target,report.tolerance,report.ceiling)
  const over=r.peak>report.ceiling+1e-10
  put('badge',over?L('Peak over','峰值超限'):ok?L('In range','达标'):L('Outside target','未达标'))
  el('badge').className=ok?'ok':''
  el('wav').disabled=!ok
  put('db',db(tick))
  el('gain').value=tick
  el('gain').setAttribute('aria-valuetext',db(tick)+' dB')
  const stats=[[L('Integrated · LUFS','综合 · LUFS'),num(r.lufs)],[L('Peak · dBFS','峰值 · dBFS'),num(r.peak)],
    [L('Gate · LUFS','门限 · LUFS'),num(r.gate)],[L('Included','计入'),r.kept+' / '+r.blocks]]
  el('meters').innerHTML=stats.map(([k,v])=>'<div>'+k+'<b>'+v+'</b></div>').join('')
  put('duration',num(audio.frames/48000)+' s · '+audio.channels+' ch')
  const graph=el('graph'), w=Math.max(1,graph.clientWidth-42)
  const y=v=>8+(Math.max(0,Math.min(90,10-v)))*1.39
  let svg=''
  for(const l of [0,-20,-40,-60,-80]){
    svg+='<path stroke="#3b5059" d="M36 '+y(l)+'h'+w+'"/><text x="0" y="'+(y(l)+4)+'" fill="#cad8dc">'+l+'</text>'
  }
  const n=Math.min(r.blocks,Math.max(1,Math.floor(w/3))), step=w/n
  for(let i=0;i<n;i++){
    const p=Math.max(...audio.blocks.slice(Math.floor(i*r.blocks/n),Math.floor((i+1)*r.blocks/n)))
    const v=p?loudness(p)+g:-Infinity
    const color=v>r.gate?'#6ce4d3':v>-70?'#f6d05c':'#738898'
    svg+='<rect x="'+(36+i*step)+'" y="'+y(v)+'" width="'+(step*.81)+'" height="'+Math.max(1,134-y(v))+'" fill="'+color+'"/>'
  }
  svg+='<path d="M36 '+y(r.gate)+'h'+w+'" stroke="white" stroke-dasharray="3 4"/>'
  for(const f of [0,.5,1]) svg+='<text x="'+(36+w*f)+'" y="153" fill="#cad8dc" text-anchor="'+(f===0?'start':f===1?'end':'middle')+'">'+num(f*(r.blocks-1)/10)+'s</text>'
  graph.innerHTML=svg
  graph.setAttribute('aria-label',L('Blocks above absolute gate ','超过绝对门限的块数 ')+r.absolute+L(', included ',', 计入 ')+r.kept)
  for(const b of el('windows').children) b.setAttribute('aria-pressed',tick>=+b.dataset.a && tick<=+b.dataset.b)
  const {windows,target,tolerance,one,baseline,input}=report
  const center=report.closest??0
  const lo=zoom?Math.max(LOW,(windows[0]?.[0]??center)-100):LOW
  const hi=zoom?Math.min(HIGH,(windows.at(-1)?.[1]??center)+100):HIGH
  const c=el('curve'), width=Math.max(1,c.clientWidth-61)
  const x=t=>48+(t-lo)*width/(hi-lo)
  const span=zoom?tolerance+1.4:54
  const Y=v=>89+72*(target-v)/span
  svg='<defs><clipPath id="area"><rect x="48" y="12" width="'+width+'" height="154"/></clipPath></defs>'
  svg+='<rect x="48" width="'+width+'" y="'+Y(target+tolerance)+'" height="'+(144*tolerance/span)+'" fill="#b2eadf"/>'
  for(const l of [target+span,target,target-span]){
    svg+='<path stroke="#abbcbe" stroke-dasharray="3 3" d="M48 '+Y(l)+'h'+width+'"/><text x="0" y="'+(Y(l)+4)+'">'+Number(l.toFixed(2))+'</text>'
  }
  const cap=Math.max(lo,Math.min(hi,report.cap))
  svg+='<rect x="'+x(cap)+'" y="12" width="'+(x(hi)-x(cap))+'" height="154" fill="#f8dad3" opacity=".8"/>'
  let path=''
  for(let i=lo;i<=hi;i++){
    const v=curve[i-LOW]
    if(v!==null) path+=(path?'L':'M')+x(i).toFixed(2)+' '+Y(v).toFixed(2)
  }
  svg+='<g clip-path="url(#area)"><path fill="none" stroke="#123641" stroke-width="2.3" d="'+path+'"/>'
  for(const [a,b] of windows) svg+='<path stroke="#006459" stroke-width="6" d="M'+x(a)+' 161H'+Math.max(x(b),x(a)+1)+'"/>'
  if(tick>=lo && tick<=hi){
    svg+='<path stroke="#aa420e" stroke-width="2" d="M'+x(tick)+' 12V166"/>'
    if(r.lufs!==null)svg+='<circle cx="'+x(tick)+'" cy="'+Y(r.lufs)+'" r="5" fill="#aa420e"/>'
  }
  svg+='</g>'
  for(const t of [lo,hi])svg+='<text x="'+x(t)+'" y="184" text-anchor="'+(t===lo?'start':'end')+'">'+db(t)+' dB</text>'
  c.innerHTML=svg
  c.setAttribute('aria-label',L('Integrated loudness by gain. Valid ranges listed alongside.','增益与综合响度。所有可行区间见列表。'))
  put('zoom',zoom?L('Full scale','全范围'):L('Zoom in','放大'))
  put('hint',L('The light band is the target. Dark green bars mark valid gains. Pink exceeds the sample limit. A drop can occur when new blocks enter the average. ','浅色带标示目标，深绿色条标示可用增益，粉色表示采样峰值超限。新增分块进入平均值时，响度可能下降。')+
    (tick<lo||tick>hi?L('Selection outside zoom. ','当前选择在放大范围外。'):'')+
    (n<r.blocks?L('Timeline shows grouped maxima.','时间图显示各组最大值。'):''))
  put('solutions',windows.length+L(' gain ranges',' 个增益区间'))
  put('best',report.best!==null?L('Best fit','最佳匹配'):L('Closest','最接近'))
  el('best').disabled=report.closest===null
  put('inputVal',L('Source','音源')+'  '+num(input.lufs))
  put('outVal',L('Selected','选中')+'  '+num(r.lufs))
  put('offset',L('One pass ','一次补差 ')+db(one)+' dB')
  put('baseVal',num(baseline?.lufs)+' LUFS')
  el('once').disabled=one===null
}

function move(t){
  tick=Math.max(LOW,Math.min(HIGH,t))
  put('confirm','')
  plot()
}

function fail(e){
  report=null
  el('panel').hidden=true
  put('error',L('Check the file or settings. ','请核查文件格式或参数。')+e.message)
}
function refresh(){
  try{
    if(!audio) return
    if(!settings.every(k=>el(k).validity.valid && el(k).value!==''))
      throw Error(L('Use −40…−12, 0.01…2 and −12…0 respectively, up to two decimals.','依次为 −40 至 −12，0.01 至 2，−12 至 0，最多两位小数。'))
    report=solve(audio.blocks,audio.peak,...settings.map(id=>+el(id).value))
    put('error','')
    el('panel').hidden=false
    el('windows').replaceChildren(...report.windows.map(([a,b])=>{
      const btn=document.createElement('button')
      btn.textContent=db(a)+' … '+db(b)+' dB'
      btn.dataset.a=a;btn.dataset.b=b
      btn.onclick=()=>move(Math.round((a+b)/2))
      return btn
    }))
    if(!report.count)put('windows',L('No match. Check the closest reading or adjust limits. A dash means no reading.','无解。可检查最接近的读数或调整限制。横线表示无读数。'))
    el('csv').disabled=!report.count
    el('readings').innerHTML='<div><span id="inputVal"></span><b id="outVal"></b></div><button id="once"><span id="offset"></span><span id="baseVal"></span></button>'
    el('once').onclick=()=>move(report.one)
    move(report.closest??0)
  } catch(e){fail(e)}
}
function openBytes(data,title=''){
  bytes=data
  audio=analyse(data)
  curve=response(audio.blocks)
  name=title
  localise()
  if(name)el('scene').value='3'
  refresh()
}
function download(blob,file){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=file;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
el('load').onclick=()=>el('file').click()
el('file').onchange=async e=>{
  const file=e.target.files[0]
  if(!file) return
  const id=++pending
  e.target.value=''
  audio=report=bytes=null
  el('panel').hidden=true
  put('error','')
  name=''
  localise()
  el('scene').selectedIndex=-1
  try{
    if(file.size>MAX) throw Error('70 MiB max')
    const data=new Uint8Array(await file.arrayBuffer())
    if(id===pending)openBytes(data,file.name)
  }catch(err){if(id===pending)fail(err)}
}
el('scene').onchange=e=>{pending++;openBytes(demo(+e.target.value))}
el('reset').onclick=()=>{for(const k of settings)el(k).value=el(k).defaultValue; refresh()}
el('gain').oninput=e=>move(+e.target.value)
el('back').onclick=()=>move(tick-1)
el('forth').onclick=()=>move(tick+1)
el('best').onclick=()=>move(report.closest)
el('zoom').onclick=()=>{zoom=!zoom;plot()}
el('lang').onclick=()=>{const old=tick; zh=!zh;localise();if(audio){refresh();if(report)move(old)}}

el('csv').onclick=()=>download(new Blob([csv(report)],{type:'text/csv'}),'gain-ranges.csv')
el('wav').onclick=()=>{
  try{
    const {out,meter}=render(bytes,tick,report)
    download(new Blob([out],{type:'audio/wav'}),'gateweave.wav')
    put('confirm',L('Verified ','已复测 ')+num(meter.lufs)+' LUFS · '+num(meter.peak)+' dBFS')
  }catch(e){put('confirm',L('Export blocked. Try a nearby gain. ','导出被阻止，请试试附近档位。')+e.message)}
}
for(const k of settings)el(k).oninput=refresh
function redraw(){
  if(report && el('graph').clientWidth>42 && el('curve').clientWidth>61) plot()
}
window.onresize=redraw
const sizes=new ResizeObserver(redraw)
sizes.observe(el('graph'))
sizes.observe(el('curve'))
openBytes(demo())
