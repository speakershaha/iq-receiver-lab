'use strict';

// Interleaved float32 I,Q. One four-second record at 250,000 complex samples/s.
const fs = 250000, tau = 2 * Math.PI, count = 4 * fs;
const stride = 10, radius = 250;

function synthesize(data, seed = 9103) {
  if (!/^[01]{3328}$/.test(data)) throw Error('Expected 32 encoded groups');
  const seq = ('0'.repeat(208) + data).padEnd(4750, '0');
  let sign = 1, phase = 0;
  const signs = Array.from(seq, b => sign *= b === '1' ? -1 : 1);
  const iq = new Float32Array(2 * count), noise = new Float32Array(iq.length);
  function uniform() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  }
  for (let i = 0; i < count; i++) {
    const radius = Math.sqrt(-2 * Math.log(uniform())), angle = tau * uniform();
    noise[2*i] = radius * Math.cos(angle);
    noise[2*i+1] = radius * Math.sin(angle);
    iq[2*i] = Math.cos(phase);
    iq[2*i+1] = Math.sin(phase);
    const t = i / fs, k = t * 1187.5, j = Math.floor(k);
    const pulse = signs[j] * (k - j < 0.5 ? 1 : -1);
    const hz = 6000 + 7500 * Math.cos(tau * 19000 * t) + 3000 * pulse * Math.cos(tau * 57000 * t);
    phase = (phase + tau * hz / fs) % tau;
  }
  return { iq, noise };
}

// Slope of unwrapped pilot phase, using complete 40 ms windows.
function pilot(x) {
  const len = 10000, n = Math.floor(x.length / len);
  let prev = 0, phase = 0, xy = 0, xx = 0;
  for (let j = 0; j < n; j++) {
    let a = 0, b = 0;
    for (let i = j * len; i < (j + 1) * len; i++) {
      const w = tau * 19000 * i / fs;
      a += x[i] * Math.cos(w);
      b -= x[i] * Math.sin(w);
    }
    const p = Math.atan2(b, a), t = j - (n - 1) / 2;
    phase += Math.atan2(Math.sin(p - prev), Math.cos(p - prev));
    prev = p;
    xy += t * phase;
    xx += t * t;
  }
  return 19000 + xy / xx * fs / (tau * len);
}

function baseband(x, hz) {
  const h = Array.from({length: 2 * radius + 1}, (_, k) => {
    const i = k - radius;
    const sinc = i ? Math.sin(tau * 2700 * i / fs) / (Math.PI * i) : 5400 / fs;
    return sinc * (0.54 + 0.46 * Math.cos(Math.PI * i / radius));
  });
  const dc = h.reduce((a, b) => a + b, 0);
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const phase = tau * hz * i / fs;
    y[i] = -x[i] * Math.sin(phase);
    x[i] *= Math.cos(phase);
  }
  const I = [], Q = [];
  for (let k = 0; k + h.length <= x.length; k += stride) {
    let a = 0, b = 0;
    for (let i = 0; i < h.length; i++) {
      a += h[i] * x[k+i];
      b += h[i] * y[k+i];
    }
    I.push(a / dc);
    Q.push(b / dc);
  }
  return [I, Q];
}

function interpolate(s, t) {
  const j = Math.floor(t);
  return s[j] + (t - j) * (s[j+1] - s[j]);
}

function decisions(I, Q, step) {
  const n = Math.floor((I.length - 2) / step) - 1;
  const pair = (s, t) => interpolate(s, t) - interpolate(s, t + step / 2);
  let best = 0, peak = -1;
  for (let p = 0; p < 64; p++) {
    let energy = 0;
    for (let k = 1; k < n; k++) {
      const t = (k + p / 64) * step;
      energy += pair(I, t)**2 + pair(Q, t)**2;
    }
    if (energy > peak) { best = p; peak = energy; }
  }
  const samples = Array.from({length: n - 1}, (_, i) => {
    const t = (i + 1 + best / 64) * step;
    return [pair(I, t), pair(Q, t)];
  });
  // Squaring removes the BPSK sign. Track the axis over 64 symbols.
  let last = 0, unwrapped = 0;
  const axes = [];
  for (let k = 0; k < samples.length; k += 64) {
    let a = 0, b = 0;
    for (const [u, v] of samples.slice(k, k + 64)) {
      a += u*u - v*v;
      b += 2*u*v;
    }
    const p = Math.atan2(b, a);
    unwrapped += Math.atan2(Math.sin(p - last), Math.cos(p - last));
    axes.push(unwrapped / 2);
    last = p;
  }
  const signs = samples.map(([u,v], i) => {
    const t = Math.max(0, Math.min(axes.length - 1, (i - 31.5) / 64));
    const axis = t === axes.length - 1 ? axes.at(-1) : interpolate(axes, t);
    return Number(u * Math.cos(axis) + v * Math.sin(axis) > 0);
  });
  return { phase: best, bits: signs.slice(1).map((v,i) => v ^ signs[i]).join('') };
}

function demod(iq) {
  if (!(iq instanceof Float32Array) || iq.length !== 2 * count || !iq.every(Number.isFinite))
    throw Error('Expected one million finite complex samples');
  const x = new Float64Array(count - 1);
  let sum = 0;
  for (let i = 0; i < x.length; i++) {
    const a = iq[2*i], b = iq[2*i+1], c = iq[2*i+2], d = iq[2*i+3];
    x[i] = Math.atan2(a*d - b*c, a*c + b*d);
    sum += x[i];
  }
  for (let i = 0; i < x.length; i++) x[i] -= sum / x.length;
  const pilotHz = pilot(x);
  const [I, Q] = baseband(x, 3 * pilotHz);
  return { pilotHz, ...decisions(I, Q, fs * 16 / pilotHz / stride) };
}

module.exports = { synthesize, demod };
