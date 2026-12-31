# Why the usable range can split

[EBU Tech 3343 §11.1.1](https://tech.ebu.ch/docs/tech/tech3343.pdf) describes the integrated measurement gates. The filter constants and channel power model follow [ITU-R BS.1770-5 Annex 1](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I%21%21PDF-E.pdf). FFmpeg's ebur128 filter serves as an independent meter. GateWeave addresses a different editing question. Given two limits, which settings on a fixed gain control meet both? A single offset is cheap and usually worked in the ordinary-level trials.

## Implementation and tradeoffs

1. `audio.mjs` reads little-endian RIFF, one format before one data chunk, declared size and padding required. Extensible PCM and float require full valid bits, standard subtypes and either no mask or centre mono or left/right stereo. Float inputs must be finite with magnitude at most 16. Metadata chunks are skipped, their semantics are unchecked. There is no resampler, dual-mono boost or limiter.
2. Two biquads per channel start from zero. Sum the squared K-weighted samples across channels. Group into 100 ms hops and combine four adjacent hops per complete block. Ignore the last partial hop for integration but include every sample in the peak.
3. For gain g in dB, the integrated reading for a retained set with original mean power M is −0.691 + 10 log10 M + g. First keep powers strictly above 10^((−70 − g + 0.691)/10). Keep members of that set strictly above one tenth of its mean. When the first gate admits more weak blocks, its unscaled mean cannot increase. The second gate can therefore admit additional blocks. This can reduce the final mean sharply enough to outweigh an increase in gain.
4. `core.mjs` sorts powers from high to low. Each gate is a prefix. As g rises, neither prefix needs to shrink. Maintain both sums and counts with forward cursors. Scan up to 9,601 ticks, stopping at the peak cap. Merge only adjacent hits and minimise absolute error, keeping the earlier tick for exact ties. For B blocks and G settings this takes O(B log B + G) time and O(B + G) space including results. Additional single-point queries sort again for simplicity. The UI also scans above the peak limit to show the excluded region.
5. Predictions assume linear scaling, binary64 arithmetic, strict gate tests and 1e−10 slack in LU and dB for target and peak comparisons. Results cover a discrete grid. Near either gate, other meters, filter initialisation, rounding or a float render can change membership. Export runs the same analysis on the encoded output. At a predicted −4 dBFS cap one test produces a tiny float overshoot. The export is refused and the next lower tick passes.

## Evidence from one Linux CPU run

[Raw trials](evidence/benchmark.json) include replay seeds, timings and counterexamples. Synthetic power traces stress the gates independently of decoding. They overrepresent threshold crossings and need not correspond to physical overlapping windows. These proportions cannot estimate real-world failure rates.

| Population | Traces | Feasible | One pass succeeds | Multiple ranges |
|---|---:|---:|---:|---:|
| Ordinary |120|77|73|1|
| Quiet |120|107|0|1|
| Threshold |120|120|107|120|

For each trace all three methods had the same input and 4 s limit per method. One pass measures at unity, adds the target difference and rounds and clamps to the peak-safe grid. It took 1.08 ms total, excluding verification. Of 304 feasible cases, it missed 77 with a reading and 47 with no initial reading. The sweep took 166 ms and matched direct two-pass recomputation at every tick on 360 traces (3,456,360 decisions, 2,046 ms for direct metering). A deliberately merged gap was detected. Single-run timings include JIT effects and fixed method order. They are illustrative. The 100,000-block stress run took 67 ms for the solver against 2 s allowed. Only its selected tick was checked directly. Process peak RSS for the benchmark was 64,380 KiB against 256 MiB. This budget applies to power traces, separate from full WAV processing.

- [Demo](evidence/demo.json) uses a seeded nine-second calibration signal. The target is −23 ±0.2 LUFS with a −1 dBFS sample limit. All 88 predicted settings survived float rendering. A 180 s stereo round trip, clipped tail, damaged headers, no solution, equality at both gates and a malformed CLI input are covered in tests.
- [FFmpeg comparison](evidence/reference.json) on 16 generated PCM and float inputs found maximum differences of 0.04965 LU and 0.049275 dB against printed tenths, below 0.2 LU and 0.1 dB. It detected three modified readings and a last-sample spike. This is a cross-check on stable signals, not a formal conformance suite.
- [Speech and renders](evidence/speech.json) use one synthetic announcement at four input trims and the endpoints and middle of each demo window. At unity trim both methods agreed. At −50 dB trim the offset predicted −23.467 LUFS and the selected render measured −23.0 LUFS in FFmpeg. These are generated tests. No field recordings or listener study were used.
- [Browser](evidence/browser.txt) checks the project subpath, both languages, keyboard, limit changes, error recovery, download, reload, re-import, interactions, resources and console at four Chromium widths. Axe checks WCAG 2.1 A/AA tags on three states per width. For uncertain SVG contrast it checks foreground and background and text bounds separately. Viewports simulate phone dimensions. Screen readers, physical devices and other engines remain untested.

## Reproduce

The runtime needs only Node or a modern browser. Versions are in runtime.lock. Run the first two checks offline. The meter checks require FFmpeg with ebur128 and flite. QA also requires system Chromium, the pinned Python packages and axe-core. Install the QA tools once or supply a cached wheelhouse and npm cache.

```sh
node --test test.mjs
node benchmark.mjs > ../run.json
python3 -m venv ../qa-env
. ../qa-env/bin/activate
python -m pip install -r requirements.txt
python -B reference.py
python -B speech.py
npm ci --prefix qa --ignore-scripts
python -B browser.py ../shots --axe qa/node_modules/axe-core/axe.min.js
```

To rebuild both ZIPs run `python3 -B release.py ../delivery` in a clean source checkout or extracted source archive. Keep the checkout clean by installing the browser QA packages in a separate copy or by building archives before npm ci. The web archive includes only the seven files in release.WEB. Compare outputs by trial ID, ignoring timing and environment fields. FFmpeg builds and voice versions can change numerical results.

All code and generated test definitions are MIT licensed. No recordings, voices, external assets, executables or third-party libraries ship with the app. FFmpeg and Flite run separately for testing. Browser QA uses Playwright (Apache-2.0) and axe-core (MPL-2.0) under their own licences.
