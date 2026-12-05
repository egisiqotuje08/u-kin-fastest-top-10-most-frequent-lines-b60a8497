// Fastest Top-10 Most Frequent Lines.
// Lines split on LF only; CR is part of a line; empty lines ignored.
// Open-addressing hash table over raw bytes (no per-line allocation);
// a frequency histogram finds the 10th-place count so only lines at or
// above it are byte-sorted. Output: "count line", count desc, byte asc.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'))!;
const id = name.slice(0, -3);
const buf = readFileSync(join(inDir, name));
const n = buf.length;

let cap = 1 << 15;
while (cap < (1 << 21) && cap * 8 < n) cap <<= 1;
let mask = cap - 1;
let starts = new Int32Array(cap); // start+1, 0 = empty slot
let lens = new Int32Array(cap);
let counts = new Int32Array(cap);
let hashes = new Uint32Array(cap);
let distinct = 0;
let maxC = 0;

function grow(): void {
  const oS = starts, oL = lens, oC = counts, oH = hashes, oCap = cap;
  cap <<= 1; mask = cap - 1;
  starts = new Int32Array(cap); lens = new Int32Array(cap);
  counts = new Int32Array(cap); hashes = new Uint32Array(cap);
  for (let i = 0; i < oCap; i++) {
    const sp = oS[i];
    if (sp === 0) continue;
    let j = oH[i] & mask;
    while (starts[j] !== 0) j = (j + 1) & mask;
    starts[j] = sp; lens[j] = oL[i]; counts[j] = oC[i]; hashes[j] = oH[i];
  }
}

function hashLine(s: number, e: number): number {
  const len = e - s;
  let h = 2166136261 ^ len;
  if (len <= 32) {
    for (let i = s; i < e; i++) h = Math.imul(h ^ buf[i], 16777619);
  } else if (len <= 128) {
    let i = s;
    const e4 = s + (len & ~3);
    for (; i < e4; i += 4) h = Math.imul(h ^ buf.readUInt32LE(i), 16777619);
    for (; i < e; i++) h = Math.imul(h ^ buf[i], 16777619);
  } else {
    // Sampled windows: head 64B, three 16B windows, tail 64B.
    const wins = [s, s + ((len >> 2) & ~3), s + ((len >> 1) & ~3), s + (((len * 3) >> 2) & ~3), e - 64];
    const spans = [64, 16, 16, 16, 64];
    for (let w = 0; w < 5; w++) {
      const ws = wins[w], we = ws + spans[w];
      for (let i = ws; i < we; i += 4) h = Math.imul(h ^ buf.readUInt32LE(i), 16777619);
    }
  }
  h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return h >>> 0;
}

function addLine(s: number, e: number): void {
  const len = e - s;
  const h = hashLine(s, e);
  if ((distinct + 1) * 10 > cap * 7) grow();
  let j = h & mask;
  for (;;) {
    const sp = starts[j];
    if (sp === 0) {
      starts[j] = s + 1; lens[j] = len; counts[j] = 1; hashes[j] = h;
      distinct++;
      if (maxC < 1) maxC = 1;
      return;
    }
    if (hashes[j] === h && lens[j] === len) {
      const os = sp - 1;
      let same = true;
      if (len <= 16) {
        for (let i = 0; i < len; i++) if (buf[os + i] !== buf[s + i]) { same = false; break; }
      } else if (len <= 256) {
        const e4 = len & ~3;
        for (let i = 0; i < e4; i += 4) if (buf.readUInt32LE(os + i) !== buf.readUInt32LE(s + i)) { same = false; break; }
        if (same) for (let i = e4; i < len; i++) if (buf[os + i] !== buf[s + i]) { same = false; break; }
      } else {
        same = Buffer.compare(buf.subarray(os, os + len), buf.subarray(s, e)) === 0;
      }
      if (same) { const c = ++counts[j]; if (c > maxC) maxC = c; return; }
    }
    j = (j + 1) & mask;
  }
}

let pos = 0;
while (pos < n) {
  const nl = buf.indexOf(10, pos);
  const e = nl === -1 ? n : nl;
  if (e > pos) addLine(pos, e);
  if (nl === -1) break;
  pos = nl + 1;
}

// Frequency histogram to find the 10th-place count threshold.
const hist = new Int32Array(maxC + 1);
for (let j = 0; j < cap; j++) if (starts[j] !== 0) hist[counts[j]]++;
let need = 10, thresh = 1;
for (let c = maxC; c >= 1; c--) {
  need -= hist[c];
  if (need <= 0) { thresh = c; break; }
  thresh = c;
}
// Candidates: every line with count >= thresh (the tie at 10th place is
// settled by byte order inside this candidate set, never by table order).
const cand: number[] = [];
for (let j = 0; j < cap; j++) if (starts[j] !== 0 && counts[j] >= thresh) cand.push(j);
cand.sort((a, b) => {
  const dc = counts[b] - counts[a];
  if (dc !== 0) return dc;
  return Buffer.compare(
    buf.subarray(starts[a] - 1, starts[a] - 1 + lens[a]),
    buf.subarray(starts[b] - 1, starts[b] - 1 + lens[b]),
  );
});
const parts: Buffer[] = [];
for (const j of cand.slice(0, 10)) {
  parts.push(
    Buffer.from(`${counts[j]} `, 'utf8'),
    buf.subarray(starts[j] - 1, starts[j] - 1 + lens[j]),
    Buffer.from('\n', 'utf8'),
  );
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${id}.out`), Buffer.concat(parts));
