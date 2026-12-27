# RDS group synchronization from synthetic IQ

**Can every checkword pass on a group that spans a missing bit?** Yes. In a 12-group Radio Data System (RDS) stream, deleting source bit 519 or 520 gives exactly the same 1,247 received bits. One deletion breaks the group at 416. The other leaves it intact.

![Two adjacent zeros produce identical observations. An indexed receiver relocks in 208 bits instead of 312 for deletion 519.](comparison.svg)

Run from this directory with **Node.js 20+**. The lab uses built-in modules, runs offline on CPU and needs no package install or radio. [中文快速上手](QUICKSTART.zh-CN.md)

```sh
node lab.js demo
node test.js
```

The demo prints `Identical received streams: true`. For deletion 519, the adaptive receiver delivers 11 groups with matching payloads. Only 10 have continuous, aligned source bits. With trusted source indices, all 11 intact groups are delivered. The tests check this failure explicitly.

## Two experiments

**From IQ to groups.** Run `node lab.js iq` to synthesize four seconds of complex FM, recover the pilot, select timing, track phase, differentially decode and acquire groups. Expect 32 groups matching all transmitted 104-bit words in the clean and 30 dB runs. The 0 dB run loses lock. Noise alone and silence acquire no groups. These are fixed regression points, not a sensitivity estimate.

**After hard decisions.** Run `node lab.js delete 519` and then `node lab.js delete 520`. This experiment removes one decoded bit, outside the IQ front end. The original group occupies [416, 520). On the first deletion the receiver takes bit 520 in place of 519. Both are zero. All 104 bits match, including the checkwords. A bit-only receiver cannot distinguish the two histories. Rejecting both protects one case at the cost of a good group in the other.

```sh
node lab.js sweep
node lab.js csv
node lab.js figure
```

The sweep deletes one bit at a time from the fifth group, source indices 416 through 519. Index 520 is a separate control. The CSV goes to standard output and has 520 data rows. The figure command regenerates [comparison.svg](comparison.svg) from the results. The test checks the file byte for byte.

| Policy | Intact groups delivered / 1,144 | Equal payloads | Crossings | Correct relocks / 104 | Median / max bits to confirm |
|---|---:|---:|---:|---:|---:|
| Fixed grid | 416 | 417 | 1 | 0 | — |
| Strict | 1,143 | 1,144 | 1 | 104 | 260.5 / 312 |
| Adaptive | 1,143 | 1,144 | 1 | 104 | 260.5 / 312 |
| Guard | 1,142 | 1,142 | 0 | 104 | 260.5 / 312 |
| Indexed | 1,144 | 1,144 | 0 | 104 | 259.5 / 311 |

Each run leaves 11 intact source groups. Reusing a single fixture across all offsets measures coverage. It gives no population error rate. No policy starts a lock at a false boundary in these cases. The crossing occurs *while already locked*.

## What the policies know

- **Fixed** finds two complete groups once, then stays on that grid. **Strict** reacquires with two complete groups sharing a programme identification (PI) code. It bridges one bad slot when the next group is valid on the same grid.
- **Adaptive** also permits seven valid blocks out of eight with two good, matching A blocks. Only complete groups are delivered. A known PI change requires three complete groups. An initial pair can still establish the wrong station. A checkword does not authenticate a broadcaster.
- **Guard** withholds a delivered group if another same-PI candidate overlaps its final bit and ends where a new lock begins. This offline lookahead catches deletion 519 and also discards a valid group at deletion 416. It leaves lock times unchanged. It cannot guarantee detection of arbitrary gaps.
- **Indexed** resets at every gap declared by a trusted upstream bit counter. Adjacent chunks are merged. It assumes continuity inside each chunk. Renumbering after loss destroys this information. The IQ demodulator cannot provide these missing source indices.

## Interfaces and measurement

[Sync module](src/sync.js) exports `scan(bits, policy)` for binary strings with `fixed`, `strict` or `adaptive` (default), plus `guard(bits)` and `segments([{offset, bits}, ...])`. Results contain `out` group starts and half-open `locks` intervals. Plain scans use received indices. Segmented scans use source indices and return `gaps`. Overlapping chunks and malformed bits are rejected.

[Scoring](src/experiment.js) converts lock intervals to zero-based received coordinates. The transmitted labels never enter a blind receiver. The CSV reports source continuity, intact aligned groups and equality of the four 16-bit payload words separately. The payload reference is the group containing the output's first source bit. Delay counts received bits from the deletion to the exclusive end of the next correct lock. For 519, the adaptive receiver confirms [623, 831) after 312 bits. Indexed confirms [519, 727) after 208. These counts exclude processing time.

[Signal module](src/signal.js) accepts 1,000,000 interleaved complex samples at 250 kS/s. The synthetic transmitter uses a 19 kHz pilot, 57 kHz data subcarrier, 1,187.5 bits/s, rectangular biphase pulses, +6 kHz carrier offset and no audio. Input SNR uses unit complex signal power. A seeded linear congruential generator (9103) and Box–Muller transform supply Gaussian noise with variance 0.5 × 10^(−SNR/10) per axis. The receiver mixes at three times the fitted pilot frequency, uses a 501-tap low-pass filter and 10:1 decimation, tests 64 timing positions and estimates the BPSK axis in 64-symbol windows. This is a simplified offline signal model.

### Optional local broadcast input

Only use an unprotected public FM teaching or broadcast capture for which you have explicit permission to perform local processing. Keep it outside this tree. The flag is your confirmation. The program cannot verify rights. No recording, station payload, download URL or automatic fetch is included.

```sh
node lab.js capture --authorized-broadcast FILE
```

Supply a regular local file of exactly 8,000,000 bytes, headerless little-endian float32 I,Q pairs, 250 kS/s, centered on one FM station with a stereo pilot. The CLI returns only counts of decisions, locks and delivered groups. It does not print identifiers, recovered data or paths. No transmitting reference is assumed. Successful checks cannot establish a real-world BER.

Exit code **0** means the command completed, including an expected no-lock result. **2** means bad CLI arguments or rejected capture input. **1** indicates an assertion failure or unhandled runtime error. The [manual regression workflow](.github/workflows/checks.yml) runs synthetic tests with read-only repository access.

## References and status

- [ITU handbook, section on Radio Data System](https://www.itu.int/dms_pub/itu-r/opb/hdb/R-HDB-23-2011-PDF-E.pdf#page=457) for the pilot and subcarrier relationship.
- Marc Lichtman, [PySDR, RDS Decoding](https://pysdr.org/content/rds#rds-decoding), for RDS block structure, generator 0x5B9 and offset words. The [textbook](https://pysdr.org/) identifies [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) for its material. This implementation uses protocol parameters and locally generated signals. No textbook code, figure or recording is bundled.

AI generated and locally ran this implementation and regression suite. Independently reviewed and verified by the project author. No hardware measurement or original radio capture is claimed. No project license has been selected.
