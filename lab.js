'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { score, trial, sweep, loopback } = require('./src/experiment');
const { demod } = require('./src/signal');
const { scan } = require('./src/sync');

const usage = 'node lab.js [demo | delete 416..520 | sweep | csv | iq | figure | capture --authorized-broadcast FILE]';

function capture(file) {
  // A local file only. No URLs, file names, payloads or station IDs in output.
  if (/^[\\/]{2}|^[a-z]+:\/\//i.test(file)) throw Error('Local paths only');
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size !== 8000000) throw Error('Invalid file');
  const raw = fs.readFileSync(file);
  if (raw.length !== 8000000) throw Error('Invalid size');
  const samples = new Float32Array(2000000);
  for (let i = 0; i < samples.length; i++) samples[i] = raw.readFloatLE(4*i);
  const { bits } = demod(samples);
  const result = scan(bits);
  return { decisions: bits.length, locks: result.locks.length, delivered: result.out.length };
}

function main(args, io=console) {
  const [command='demo', value, file] = args;
  const print = obj => io.log(JSON.stringify(obj, null, 2));
  if (command === 'capture' && args.length === 3 && value === '--authorized-broadcast') {
    try { print(capture(file)); }
    catch { io.error('Expected a readable regular file of 1,000,000 finite CF32LE samples.'); return 2; }
    return;
  }
  if (command === 'delete' && args.length === 2 && /^\d{3}$/.test(value) &&
      Number(value) >= 416 && Number(value) <= 520) return print(score(Number(value)));
  if (args.length <= 1) {
    switch (command) {
      case 'demo':
        io.log('Identical received streams:', trial(519).bits === trial(520).bits);
        for (const d of [519,520]) {
          io.log('Deleted source bit', d);
          io.table(score(d).map(({ mode, delivered, intact, payloadEqual, crossing, delay }) =>
            ({ mode, delivered, intact, payloadEqual, crossing, delay })));
        }
        return;
      case 'iq': return print(loopback());
      case 'sweep': return print(sweep().summary);
      case 'csv': {
        const { rows } = sweep();
        io.log(Object.keys(rows[0]).join(','));
        for (const row of rows) io.log(Object.values(row).join(','));
        return;
      }
      case 'figure':
        fs.writeFileSync(path.join(__dirname, 'comparison.svg'), require('./figure')());
        return;
    }
  }
  io.error(usage);
  return 2;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2)) ?? 0;
module.exports = main;
