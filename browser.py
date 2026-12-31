"""Black box subpath tests. Use --live after deployment, with the same staged files."""
import argparse
import re
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
import threading
from urllib.parse import urljoin
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from release import ROOT, WEB


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve(path, live):
    if live:
        yield 'https://loaff123.github.io/gateweave/'
        return
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=path)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/gateweave/'
        finally:
            server.shutdown()


def run(browser, base, width, height, folder, axe):
    page = browser.new_page(viewport=dict(width=width, height=height), has_touch=width<=390)
    page.set_default_timeout(8000)
    errors, hits, scans = [], set(), []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type in ('warning','error') else None)
    page.on('requestfailed', lambda r: errors.append((r.url,r.failure)))
    page.on('response',lambda r:hits.add(r.url) if r.ok or r.status==304 else errors.append(r.status))
    loc=page.locator

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    def audit(stage):
        if not axe:
            return
        if not page.evaluate("typeof axe === 'object'"):
            page.add_script_tag(path=axe)
        result=page.evaluate("""async () => {
          const a=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
          return {pass:a.passes.length, review:a.incomplete.flatMap(v=>v.nodes.map(n=>[v.id,n.target[0],n.failureSummary])),
            violations:a.violations.map(v=>[v.id,v.nodes.slice(0,2).map(n=>[n.target,n.failureSummary])])}
        }""")
        review=result.pop('review')
        for rule,target,reason in review:
            assert rule=='color-contrast' and 'text' in target and loc(target).count(),(stage,target,reason)
            assert loc(target).evaluate_all("""nodes=>nodes.every(e=>{
              const graph=e.closest('svg'), style=getComputedStyle(e)
              if(!graph || e.localName!=='text')return false
              const dark=graph.id==='graph'
              const bg=getComputedStyle(graph).backgroundColor
              const b=e.getBBox()
              return (dark ? bg==='rgb(16, 29, 36)' && style.fill==='rgb(202, 216, 220)'
                : bg==='rgb(255, 255, 255)' && style.fill==='rgb(0, 0, 0)') &&
                b.x>=-1 && b.x+b.width<=graph.clientWidth+1 &&
                (b.x+b.width<=(dark?36:48) || b.y>=(dark?134:166))
            })"""),target
        result['separateSVGChecks']=len(review)
        assert not result['violations'],(width,stage,result)
        scans.append([stage,result])

    def save(sel):
        with page.expect_download() as info:
            loc(sel).click()
        return info.value.path().read_bytes()

    def shots(suffix):
        page.evaluate("window.scrollTo(0,0)")
        page.mouse.move(0,0)
        layout()
        page.screenshot(path=folder/f'{width}{suffix}.jpg',full_page=True,quality=82)

    page.goto(base,wait_until='networkidle')
    assert {base,*[base+f for f in WEB if f.endswith(('.mjs','.css'))]}<=hits,hits
    def gain():
        return loc('#db').inner_text()
    assert gain()=='+42.45'
    assert loc('#windows button').count()==3
    # Exercise transient zero geometry, e.g. when an embedded panel is hidden.
    loc('#panel').evaluate('''p=>{
      p.hidden=true
      window.dispatchEvent(new Event("resize"))
      p.hidden=false
      window.dispatchEvent(new Event("resize"))
    }''')
    assert not errors,errors[:4]
    shots('')
    audit('default')
    assert save('#csv')==subprocess.check_output(['node','cli.mjs','demo','--csv'])
    wav=save('#wav')
    assert 'Verified' in loc('#confirm').inner_text()
    meter=json.loads(subprocess.check_output(['node','cli.mjs','-'],input=wav))
    assert abs(meter['input']['lufs']+23)<.001 and meter['input']['peak'] < -1
    loc('#once').press('Enter')
    assert gain()=='+39.65' and loc('#wav').is_disabled() and not loc('#confirm').inner_text()
    loc('#windows button').nth(1).press('Space')
    assert gain()=='+42.07' and loc('#wav').is_enabled()
    loc('#gain').press('ArrowLeft')
    assert gain()=='+42.06'
    loc('#best').click()
    loc('#lang').click()
    assert gain()=='+42.45' and '增益' in loc('#pick').inner_text()
    shots('-zh')
    loc('#zoom').click()
    loc('#gain').press('End')
    assert loc('#wav').is_disabled() and '峰值超限' in loc('#badge').inner_text()
    loc('#scene').select_option('1')
    assert gain()=='+2.10'
    loc('#scene').select_option('2')
    assert loc('#wav').is_disabled() and loc('#once').is_disabled()
    audit('no-match')
    loc('#target').fill('-99')
    assert loc('#panel').is_hidden() and loc('#error').inner_text()
    loc('#reset').click()
    loc('#file').set_input_files(dict(name='broken.wav',mimeType='audio/wav',buffer=wav[:-4]))
    assert loc('#panel').is_hidden()
    loc('#error').filter(has_text='Malformed').wait_for()
    loc('#lang').click()
    assert loc('#scene').input_value()==''
    loc('#scene').select_option('0')
    assert gain()=='+42.45'
    loc('#lang').click()
    loc('#file').set_input_files(dict(name='render.wav',mimeType='audio/wav',buffer=wav))
    loc('#wav').wait_for()
    assert gain()=='0.00' and 'render.wav' in loc('#help').inner_text()
    loc('#lang').click()
    assert gain()=='0.00'
    audit('import')
    loc('#scene').select_option('0')
    assert gain()=='+42.45'
    layout()
    page.reload(wait_until='networkidle')
    assert gain()=='+42.45' and loc('html').get_attribute('lang')=='en'
    assert not errors and all(s.startswith(base) for s in hits),(errors,hits)
    print(json.dumps(dict(width=width,height=height,scans=scans,errors=errors,
                          resources=sorted(s[len(base):] for s in hits))),flush=True)
    page.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--live',action='store_true')
    parser.add_argument('--axe',type=Path)
    args=parser.parse_args()
    args.output.mkdir(exist_ok=True,parents=True)
    target=args.output/'stage'/'gateweave'
    target.mkdir(exist_ok=True,parents=True)
    for f in WEB:
        shutil.copyfile(ROOT/f,target/f)
    assert sorted(p.name for p in target.iterdir())==sorted(WEB)
    with serve(target.parent,args.live) as base,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=shutil.which('chromium'))
        print('Chromium',b.version,'live' if args.live else 'staged')
        for f in WEB:
            if f=='.nojekyll':
                continue
            with urlopen(urljoin(base, '' if f=='index.html' else f),timeout=20) as r:
                assert r.status==200 and r.read()==(ROOT/f).read_bytes(),(f,r.status)
        for w,h in [(1366,900),(390,844),(320,740),(768,1024)]:
            run(b,base,w,h,args.output,args.axe)
        b.close()
