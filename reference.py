"""Compare integrated loudness and sample peak against FFmpeg on generated WAVs."""
import json
import math
import random
import re
import struct
import subprocess

RATE = 48000
SEED = 729401
# Alternating mono and stereo exercises channel weighting and phase cancellation.
# Each row is a deterministic test signal, not field data.
CASES = [
    # layout, noise colour, envelope, scale, encoding
    ('mono', 'white', 'steady', .1, 's16'),
    ('mirror', 'white', 'steady', .1, 's16'),
    ('mono', 'dark', 'steady', .25, 's24'),
    ('opposite', 'dark', 'steady', .25, 's24'),
    ('mono', 'bright', 'steady', .05, 's32'),
    ('right', 'bright', 'steady', .05, 's32'),
    ('mono', 'white', 'quiet-head', .15, 'f32'),
    ('split', 'dark', 'quiet-head', .4, 'f32'),
    ('mono', 'bright', 'pause', .05, 's16'),
    ('opposite', 'bright', 'pause', .05, 's16'),
    ('mono', 'white', 'tail', .002, 's24'),
    ('right', 'white', 'tail', .002, 's24'),
    ('mono', 'white', 'steady', .0005, 'f32'),
    ('mirror', 'white', 'steady', .0005, 'f32'),
    ('mono', 'dark', 'quiet-head', .8, 's32'),
    ('split', 'white', 'quiet-head', .2, 's32'),
]


def fixture(layout, colour, envelope, scale, encoding):
    channels = 1 if layout == 'mono' else 2
    width = int(encoding[1:]) // 8
    stride = channels * width
    data = bytearray()
    noise = random.Random(SEED)
    last = smooth = 0.
    # The last 50 ms tests the distinction between peak and complete blocks.
    frames = 2 * RATE + RATE // 20
    for i in range(frames):
        x = 2 * noise.random() - 1
        smooth += .005 * (x - smooth)
        y = {'white': x, 'dark': smooth, 'bright': (x-last)/2}[colour]
        last = x
        gain = scale
        if envelope == 'quiet-head' and i < RATE:
            gain *= .02
        if envelope == 'pause' and RATE // 2 <= i < 3 * RATE // 2:
            gain = 0.
        if envelope == 'tail' and i >= 2 * RATE:
            gain = .85
        v = gain * y
        pair = {'mono': (v,), 'mirror': (v, v), 'opposite': (v, -v),
                'right': (0., v), 'split': (v, gain*x/4)}[layout]
        for value in pair:
            if encoding == 'f32':
                data.extend(struct.pack('<f', value))
            else:
                n = round(value * (1 << (8 * width - 1)))
                data.extend(n.to_bytes(width, 'little', signed=True))
    head = struct.pack('<4sI4s4sIHHIIHH4sI', b'RIFF', 36+len(data), b'WAVE',
                       b'fmt ', 16, 3 if encoding == 'f32' else 1, channels,
                       RATE, RATE*stride, stride, width*8, b'data', len(data))
    return head + data


def ffmpeg(wav):
    command = ['ffmpeg', '-hide_banner', '-nostdin', '-nostats', '-i', 'pipe:0',
               '-af', 'ebur128=peak=sample:framelog=verbose', '-f', 'null', '-']
    log = subprocess.run(command, check=True, input=wav, capture_output=True,
                         timeout=10).stderr.decode()
    summary = log.split('Summary:')[-1]
    return {k: float(re.search(pattern, summary)[1]) for k, pattern in [
        ('lufs', r'\bI:\s+([\d.-]+) LUFS'), ('peak', r'Peak:\s+([\d.-]+) dBFS')]}


def check(reading, expected):
    for key, limit in [('lufs', .2), ('peak', .1)]:
        if not abs(reading[key] - expected[key]) <= limit:
            raise AssertionError((key, reading, expected))
    if reading['blocks'] != 17:
        raise AssertionError(reading['blocks'])


def gateweave(wav):
    out = subprocess.run(['node', 'cli.mjs', '-'], check=True, input=wav,
                         stdout=subprocess.PIPE, timeout=10).stdout
    return json.loads(out)['input']


def main():
    rows = []
    for case in CASES:
        wav = fixture(*case)
        expected = ffmpeg(wav)
        reading = gateweave(wav)
        check(reading, expected)
        rows.append(dict(case=case, ffmpeg=expected, gateweave={
            k: round(reading[k], 6) for k in ('lufs', 'peak', 'blocks')}))
    caught = []
    for field, offset in [('lufs', 3.01), ('peak', -6.02), ('blocks', 1)]:
        damaged = dict(reading)
        damaged[field] += offset
        try:
            check(damaged, expected)
        except AssertionError:
            caught.append(field)
        else:
            raise AssertionError('missed damage to ' + field)
    # Corrupt just the last sample in a real stereo fixture. The final partial
    # hop must affect the peak, even though integrated loudness stays unchanged.
    spike = gateweave(wav[:-4] + (-2**31).to_bytes(4, 'little', signed=True))
    if abs(spike['peak']) > 1e-8 or spike['lufs'] != reading['lufs']:
        raise AssertionError(spike)
    try:
        check(spike, expected)
    except AssertionError:
        caught.append('last-sample spike')
    else:
        raise AssertionError('missed damaged input')
    max_error = {key: round(max(abs(r['ffmpeg'][key] - r['gateweave'][key])
                                for r in rows), 6) for key in ['lufs', 'peak']}
    version = subprocess.check_output(['ffmpeg', '-version'], text=True).split()[2]
    print(json.dumps(dict(ffmpeg=version, seed=SEED, n=len(rows), max_error=max_error,
                          rejected=caught, rows=rows), indent=2))


if __name__ == '__main__':
    main()
