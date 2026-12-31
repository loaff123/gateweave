# GateWeave

[Open GateWeave · 在线体验](https://loaff123.github.io/gateweave/)

A 9-second calibration clip has **three separate gain ranges** that bring it within 0.2 LU of −23 LUFS. Adding the difference between the target and the original meter reading lands at −25.13 LUFS. Gain changes which quiet blocks the meter counts.

GateWeave finds every working 0.01 dB setting in a specified range for a clip under a sample peak limit. Use it to check a quiet voice take or to explain a surprising loudness reading. The browser runs the measurement locally and never plays the clip.

## Try it offline

Node 24, no packages. Run from the source directory.

```sh
node cli.mjs demo --csv
```

```csv
first_gain_db,last_gain_db,ticks
41.59,41.98,40
42.03,42.10,8
42.26,42.65,40
```

```sh
node cli.mjs demo --out checked.wav
node cli.mjs checked.wav -23 0.2 -1
node cli.mjs demo -23 0.2 -1 --out alternate.wav 4207
```

Replace `demo` with a WAV path or `-` for stdin. The positional values are target LUFS, tolerance in LU and maximum sample dBFS. Without flags you get JSON. Gains in JSON and the optional last argument are **integer hundredths of a dB**. A null best means no feasible setting. Null readings indicate missing measurements or silence. The closest reading can be outside tolerance. CSV lists predicted inclusive ranges. Export measures the new float32 bytes again, refuses either limit violation and requires a new file. If rounding changes the result, try a neighbouring tick within a listed range.

To use the interface locally, run `python3 -m http.server 8080 --bind 127.0.0.1` here and open http://127.0.0.1:8080/. Choose **One pass**, then **Best fit**. Watch the included block count. Select a range to try its middle, then use the gain slider's arrow keys. Full scale shows the whole scan. Each timeline bar covers one or more 400 ms measurements at 100 ms intervals. The dotted line is the effective gate. The display rounds readings, the solver compares unrounded values.

## Scope and checks

- 48 kHz mono or stereo WAV, PCM 16/24/32 or IEEE float32, 0.4–180 seconds, up to 70 MiB. Files stay in memory. The longest inputs may briefly pause the page.
- Gain −36 to +60 dB, target −40 to −12 LUFS, tolerance 0.01 to 2 LU, sample limit −12 to 0 dBFS. One fixed gain per file. Export strips metadata.
- **Check true peak separately.** Intersample peaks and codec changes can exceed a sample ceiling. This is an educational and editing aid. It provides no broadcast certification.
- Run `node --test test.mjs` and `node benchmark.mjs`. See [methods, measurements and reproduction](REPORT.md) for FFmpeg, speech, browser checks and limits. [MIT](LICENSE).

## 简体中文

同一段 9 秒校准噪声，在目标 −23 LUFS、容差 0.2 LU 下有三个互不相连的可用增益区间。用初始读数一次补差会得到 −25.13 LUFS。调整增益后，响度计纳入平均值的分块也会改变。

GateWeave 可检查轻声录音的固定增益。网页仅在当前标签页计算，不播放音频。点击“一次补差”和“最佳匹配”比较计入的分块数。点击区间选择中间档，再用滑块方向键微调。虚线显示实际门限，长音频的时间图按组显示最大值。显示值经过舍入，判定使用未舍入读数。

离线使用 Node 24，无需安装软件包。运行 `node cli.mjs demo --csv` 可复现上表，`node cli.mjs demo --out checked.wav` 导出并复测。将 demo 换成文件路径或代表标准输入的短横线。依次可填目标响度、容差和采样峰值上限。JSON 和导出命令末尾的增益参数按 0.01 dB 计，4207 表示 +42.07 dB。best 为空表示无解。CSV 是预测区间，若浮点舍入引起超限，导出会中止，可改用区间内相邻档。只写新文件。

支持 48 kHz 单声道或双声道 PCM 16/24/32 位及浮点 32 位 WAV，时长 0.4 至 180 秒，上限 70 MiB。导出移除元数据。增益 −36 至 +60 dB，目标 −40 至 −12 LUFS，容差 0.01 至 2 LU，采样峰值上限 −12 至 0 dBFS。**采样峰值无法保证真峰值合规**，交付前应另行核对。长文件可能短暂阻塞页面。

用 `node --test test.mjs` 和 `node benchmark.mjs` 运行测试和对照。详见[技术报告](REPORT.md)与 [MIT 许可](LICENSE)。
