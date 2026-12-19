'use strict';

// RDS offset words for A, B, C, D and C-prime. All coordinates count bits.
const masks = [252, 408, 360, 436, 848];
const width = 104;

function validate(bits) {
  if (typeof bits !== 'string' || /[^01]/.test(bits)) throw Error('Expected a binary string');
}

// Divide each complete 26-bit word by the generator, MSB first.
// Reject a bad A block early, since we cannot trust the programme ID.
function inspect(bits, start) {
  if (start + width > bits.length) return null;
  let pi, versionB, good = 0;
  for (let j = 0; j < 4; ++j) {
    const p = start + j * 26;
    const word = parseInt(bits.slice(p, p + 26), 2);
    if (j === 0) pi = word >>> 10;
    if (j === 1) versionB = Boolean((word >>> 10) & 0x800);
    let remainder = word;
    for (let i = 15; i >= 0; --i) {
      if (remainder & (1024 << i)) remainder ^= 0x5b9 << i;
    }
    if (remainder === masks[j === 2 && versionB ? 4 : j]) good++;
    else if (j === 0) return null;
  }
  return { pi, good };
}

function fixed(bits) {
  const out = [];
  for (let p = 0; p + 208 <= bits.length; p++) {
    if (inspect(bits, p)?.good !== 4 || inspect(bits, p + width)?.good !== 4) continue;
    for (let i = p % width; i + width <= bits.length; i += width) {
      if (inspect(bits, i)?.good === 4) out.push(i);
    }
    return { out, locks: [{ start: p, end: p + 208 }] };
  }
  return { out, locks: [] };
}

function scan(bits, policy = 'adaptive') {
  validate(bits);
  if (policy === 'fixed') return fixed(bits);
  if (!['strict', 'adaptive'].includes(policy)) throw Error('Unknown policy');
  const adaptive = policy === 'adaptive';
  const out = [], locks = [];
  let locked = false, station = null;
  for (let p = 0; p + width <= bits.length;) {
    const a = inspect(bits, p);
    const complete = a?.good === 4;
    if (locked && complete && a.pi === station) {
      out.push(p);
      p += width;
      continue;
    }
    const b = inspect(bits, p + width);
    if (locked && !complete && b?.good === 4 && b.pi === station) {
      p += width; // Bridge one erasure. Only the next group is deliverable.
      continue;
    }
    locked = false;
    // A full but unconfirmed candidate occupies its own interval in adaptive mode.
    const advance = adaptive && complete ? width : 1;
    if (!a || b?.pi !== a.pi || a.good + b.good < (adaptive ? 7 : 8)) {
      p += advance;
      continue;
    }
    const change = adaptive && station !== null && station !== a.pi;
    if (change) {
      const c = inspect(bits, p + 208);
      if (a.good + b.good !== 8 || c?.good !== 4 || c.pi !== a.pi) {
        p += advance;
        continue;
      }
    }
    const end = p + (change ? 312 : 208);
    locks.push({ start: p, end });
    if (complete) out.push(p);
    if (b.good === 4) out.push(p + width);
    if (change) out.push(p + 208);
    station = a.pi;
    locked = true;
    p = end;
  }
  return { out, locks };
}

// Offline abstention. An overlapping candidate ends where the new lock starts.
// No edit location, transmitted data or source index enters this filter.
function guard(bits) {
  const { out, locks } = scan(bits);
  const anchors = new Set(locks.map(l => l.start));
  const held = new Set(out.filter(p => {
    if (!anchors.has(p + 207)) return false;
    const other = inspect(bits, p + 103);
    return other?.good === 4 && other.pi === inspect(bits, p).pi;
  }));
  return { out: out.filter(p => !held.has(p)), locks, held: [...held] };
}

// Join adjacent chunks but reset at every declared gap. Return source coordinates.
function segments(chunks) {
  const out = [], locks = [], gaps = [];
  let start = 0, span = '';
  function flush() {
    if (!span) return;
    const r = scan(span);
    for (const p of r.out) out.push(start + p);
    for (const l of r.locks) locks.push({ start: start + l.start, end: start + l.end });
    span = '';
  }
  for (const { offset, bits } of chunks) {
    validate(bits);
    const end = start + span.length;
    if (!bits.length || !Number.isSafeInteger(offset) || offset < end ||
        !Number.isSafeInteger(offset + bits.length)) throw Error('Invalid or overlapping chunk');
    if (span && offset > end) {
      gaps.push({ start: end, missing: offset - end });
      flush();
    }
    if (!span) start = offset;
    span += bits;
  }
  flush();
  return { out, locks, gaps };
}

module.exports = { scan, guard, segments };
