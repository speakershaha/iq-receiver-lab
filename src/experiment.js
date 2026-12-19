'use strict';
const { scan, guard, segments } = require('./sync');
const { synthesize, demod } = require('./signal');

// Independent transmitter: 10-bit feedback register, MSB first.
function block(value, offset) {
  const data = value.toString(2).padStart(16, '0');
  let r = 0;
  for (const bit of data) {
    const feedback = (r >>> 9) ^ Number(bit);
    r = (r << 1) & 1023;
    if (feedback) r ^= 0x1b9;
  }
  return data + (r ^ offset).toString(2).padStart(10, '0');
}

function group(i, pi = 0x4132) {
  return block(pi, 252) + block(0x2000+i, 408) + block(0x3100+3*i, 360) + block(0x7200+7*i, 436);
}

const stream = n => Array.from({length: n}, (_, i) => group(i)).join('');
const payload = g => [0,26,52,78].map(j => g.slice(j, j+16)).join('');

function trial(deleted) {
  if (!Number.isInteger(deleted) || deleted < 416 || deleted > 520) throw Error('Invalid position');
  const source = stream(12);
  const chunks = [
    { offset: 0, bits: source.slice(0, deleted) },
    { offset: deleted+1, bits: source.slice(deleted+1) }
  ];
  const bits = chunks.map(c => c.bits).join('');
  const results = {
    fixed: scan(bits, 'fixed'),
    strict: scan(bits, 'strict'),
    adaptive: scan(bits),
    guard: guard(bits),
    indexed: segments(chunks)
  };
  return { source, bits, results };
}

// Only this scorer knows which source bit was removed.
function score(deleted) {
  const { source, bits, results } = trial(deleted);
  const origin = p => p + Number(p >= deleted);
  const first = (Math.floor(deleted / 104) + 1) * 104 - 1;
  const continuous = p => origin(p+103) === origin(p)+103;
  const valid = p => continuous(p) && origin(p) % 104 === 0;
  const same = p => {
    const start = Math.floor(origin(p) / 104) * 104;
    return payload(bits.slice(p,p+104)) === payload(source.slice(start,start+104));
  };
  return Object.entries(results).map(([mode,r]) => {
    const rx = p => mode === 'indexed' && p > deleted ? p-1 : p;
    const out = r.out.map(rx);
    const locks = r.locks.map(l => ({ start: rx(l.start), end: rx(l.end-1)+1 }));
    const correct = l => l.end-l.start === 208 && valid(l.start) && valid(l.start+104);
    const hit = locks.find(l => l.start >= first && correct(l));
    return {
      deleted, mode, delivered: out.length, continuous: out.filter(continuous).length,
      intact: out.filter(valid).length, payloadEqual: out.filter(same).length,
      crossing: out.filter(p => !continuous(p)).length,
      badLocks: locks.filter(l => !correct(l)).length,
      anchor: hit?.start ?? null, end: hit?.end ?? null,
      delay: hit ? hit.end-deleted : null, groups: hit ? Math.ceil((hit.end-first)/104) : null
    };
  });
}

function sweep() {
  const rows = Array.from({length: 104}, (_, k) => score(416+k)).flat();
  const summary = {};
  for (const mode of new Set(rows.map(r => r.mode))) {
    const batch = rows.filter(r => r.mode === mode);
    const times = batch.map(r => r.delay).filter(t => t !== null).sort((a,b) => a-b);
    const total = key => batch.reduce((sum,r) => sum + r[key], 0);
    const mid = Math.floor(times.length/2);
    summary[mode] = {
      delivered: total('delivered'), intact: total('intact'), payloadEqual: total('payloadEqual'),
      crossing: total('crossing'), badLocks: total('badLocks'), relocked: times.length,
      median: times.length ? (times[mid] + times[Math.floor((times.length-1)/2)]) / 2 : null,
      max: times.at(-1) ?? null
    };
  }
  return { rows, summary };
}

function loopback() {
  const data = stream(32);
  const { iq, noise } = synthesize(data);
  const rows = [];
  for (const condition of ['clean', '30dB', '0dB', 'noise', 'silence']) {
    const sigma = condition === '30dB' ? Math.sqrt(0.0005) : Math.SQRT1_2;
    const x = condition === 'clean' ? iq : condition === 'noise' ? noise :
      condition === 'silence' ? new Float32Array(iq.length) : iq.map((v,i) => v+sigma*noise[i]);
    const { bits } = demod(x);
    const { out, locks } = scan(bits);
    const recovered = out.map(p => bits.slice(p,p+104)).join('');
    const hasData = !['noise','silence'].includes(condition);
    rows.push({ condition, locks: locks.length, groups: out.length,
      exact: hasData ? recovered === data : null });
  }
  return rows;
}

module.exports = { block, group, trial, score, sweep, loopback };
