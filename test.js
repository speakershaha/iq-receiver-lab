'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const main = require('./lab');
const { group, block, trial, score, sweep, loopback } = require('./src/experiment');
const { scan, guard, segments } = require('./src/sync');
const { demod } = require('./src/signal');

const left = trial(519), right = trial(520);
assert.equal(left.bits, right.bits);
assert.equal(left.source.slice(519,521), '00');
assert.equal(left.bits.slice(416,520), group(4));
assert.equal(BigInt('0b'+group(4)), 0x413233480116a310c539c871aen);
for (const mode of ['adaptive','strict','guard','fixed']) {
  assert.deepEqual(left.results[mode], right.results[mode]);
}
assert(left.results.adaptive.out.includes(416));
assert.deepEqual(left.results.guard.held, [416]);
assert(!left.results.indexed.out.includes(416));
assert(right.results.indexed.out.includes(416));
assert.deepEqual(left.results.indexed.gaps, [{start:519, missing:1}]);
assert.deepEqual(left.results.adaptive.locks.at(-1), {start:623, end:831});
assert.deepEqual(left.results.indexed.locks.at(-1), {start:520, end:728});
assert.equal(score(520).find(r => r.mode === 'adaptive').crossing, 0);
console.log('PASS identical inputs, different continuity at source bits 519 and 520');

const { rows, summary } = sweep();
assert.equal(rows.length, 520);
for (const [mode, expected] of Object.entries({
  fixed:    [416,417,1,0,null,null],
  strict:   [1143,1144,1,104,260.5,312],
  adaptive: [1143,1144,1,104,260.5,312],
  guard:    [1142,1142,0,104,260.5,312],
  indexed:  [1144,1144,0,104,259.5,311]
})) {
  const s = summary[mode];
  assert.deepEqual([s.intact,s.payloadEqual,s.crossing,s.relocked,s.median,s.max], expected);
  assert.equal(s.badLocks, 0);
}

// A separate oracle tracks individual source indices, independent of score().
for (let d = 416; d <= 519; d++) {
  const { results, source, bits } = trial(d);
  const tags = Array.from(source, (_,i) => i);
  tags.splice(d, 1);
  const expected = Array.from({length:12}, (_,i) => i*104).filter(p => p !== 416);
  assert.deepEqual(results.indexed.out, expected);
  for (const row of rows.filter(r => r.deleted === d)) {
    const r = results[row.mode];
    const out = r.out.map(p => row.mode === 'indexed' ? tags.indexOf(p) : p);
    assert.equal(new Set(out).size, out.length);
    let intact = 0, same = 0, continuous = 0;
    for (const p of out) {
      assert(p >= 0 && p + 104 <= tags.length);
      const consecutive = tags.slice(p,p+104).every((tag,j) => tag === tags[p]+j);
      if (consecutive) continuous++;
      if (consecutive && tags[p] % 104 === 0) intact++;
      const ref = 104*Math.floor(tags[p]/104);
      if ([0,26,52,78].every(j => bits.slice(p+j,p+j+16) === source.slice(ref+j,ref+j+16))) same++;
    }
    assert.deepEqual([row.intact,row.continuous,row.payloadEqual], [intact,continuous,same]);
    if (row.mode !== 'fixed') {
      const late = d === 519 && row.mode !== 'indexed';
      assert.equal(row.delay, (late ? 831 : 727) - d);
      assert.equal(row.groups, late ? 3 : 2);
    }
  }
}
assert.deepEqual(trial(416).results.guard.held,[312]);
console.log('PASS 104 positions x 5 policies, including a false rejection');

const clean = left.source;
assert.equal(guard(clean).out.length,12);
assert.deepEqual(segments([{offset:0,bits:clean.slice(0,73)},{offset:73,bits:clean.slice(73)}]).out, scan(clean).out);
assert.throws(() => segments([{offset:0,bits:'01'},{offset:1,bits:'1'}]));
assert.throws(() => segments([{offset:-1,bits:'00'}]));
assert.throws(() => scan('0?'));
assert.throws(() => scan(clean, 'unknown'));
assert.equal(scan(group(1)).out.length,0);
assert.equal(scan('0'.repeat(32768)).locks.length,0);
const typeB = block(23,252)+block(0x800,408)+block(23,848)+block(90,436);
assert.equal(scan(typeB.repeat(2)).out.length,2);
for (let i=0; i<104; i++) {
  const x=clean.slice(0,i)+(1-Number(clean[i]))+clean.slice(i+1);
  assert(!scan(x).out.includes(0));
}
const other = group(0, 0x6123);
assert.equal(scan(clean+other.repeat(2)).out.length,12);
assert.equal(scan(clean+other.repeat(3)).out.length,15);
assert.equal(scan(other.repeat(2)+clean).out.length,14); // No prior station at cold start.
assert.throws(() => demod(new Float32Array(8)));
const invalid = new Float32Array(2000000);
invalid[0] = NaN;
assert.throws(() => demod(invalid));
console.log('PASS segmentation, single-bit faults, station changes and input validation');

const iq = loopback();
assert.deepEqual(iq.map(r => [r.condition,r.groups,r.exact]), [
  ['clean',32,true], ['30dB',32,true], ['0dB',0,false], ['noise',0,null], ['silence',0,null]
]);
assert.deepEqual(iq.map(r => r.locks),[1,1,0,0,0]);
console.log('PASS synthetic IQ: 32 exact groups clean and at 30 dB, no lock at 0 dB, noise or silence');

for (const args of [['delete','521'],['capture','sample'],['capture','--authorized-broadcast',__filename]]) {
  const stdout = [], stderr = [];
  const status = main(args,{log:msg=>stdout.push(msg),error:msg=>stderr.push(msg)});
  assert.equal(status,2);
  assert.equal(stdout.length,0);
  assert.equal(stderr.length,1);
}
const svg = fs.readFileSync(path.join(__dirname,'comparison.svg'),'utf8');
assert.equal(svg,require('./figure')());
console.log('PASS CLI error exits and regenerated figure');
