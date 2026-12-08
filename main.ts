import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function codePointLen(buf: Uint8Array, s: number, e: number): number {
  let n = 0;
  for (let i = s; i < e; i++) {
    if ((buf[i] & 0xc0) !== 0x80) n++;
  }
  return n;
}

function eighthCpByteEnd(buf: Uint8Array, s: number, e: number): number {
  let n = 0;
  for (let i = s; i < e; i++) {
    if ((buf[i] & 0xc0) !== 0x80) {
      if (n === 8) return i;
      n++;
    }
  }
  return n === 8 ? e : -1;
}

function lcpBytes(buf: Uint8Array, s1: number, e1: number, s2: number, e2: number): number {
  const lim = e1 - s1 < e2 - s2 ? e1 - s1 : e2 - s2;
  let k = 0;
  while (k < lim && buf[s1 + k] === buf[s2 + k]) k++;
  while (k > 0 && (buf[s1 + k] & 0xc0) === 0x80 && k < lim) k--;
  // If we stopped mid-UTF8 sequence, step back to start of that code point
  while (k > 0 && k < lim && (buf[s1 + k] & 0xc0) === 0x80) k--;
  if (k === lim && k < (e1 - s1) && (buf[s1 + k] & 0xc0) === 0x80) {
    while (k > 0 && (buf[s1 + k] & 0xc0) === 0x80) k--;
  }
  if (k === lim && k < (e2 - s2) && (buf[s2 + k] & 0xc0) === 0x80) {
    while (k > 0 && (buf[s2 + k] & 0xc0) === 0x80) k--;
  }
  return k;
}

function solve(buf: Buffer): Buffer {
  const len = buf.length;
  const groups = new Map<string, number[]>();
  const starts: number[] = [];
  const ends: number[] = [];

  let pos = 0;
  while (pos < len) {
    let nl = buf.indexOf(10, pos);
    if (nl === -1) nl = len;
    if (nl - pos >= 8) {
      const end8 = eighthCpByteEnd(buf, pos, nl);
      if (end8 !== -1) {
        const key = buf.toString('latin1', pos, end8);
        const idx = starts.length;
        starts.push(pos);
        ends.push(nl);
        let arr = groups.get(key);
        if (arr === undefined) {
          arr = [idx];
          groups.set(key, arr);
        } else {
          arr.push(idx);
        }
      }
    }
    pos = nl + 1;
  }

  let bestCount = 0;
  let bestCpLen = 0;
  let bestStart = 0;
  let bestEnd = 0;

  const cmpLine = (a: number, b: number) =>
    buf.compare(buf, starts[b], ends[b], starts[a], ends[a]);

  const better = (cnt: number, cpLen: number, s: number, e: number): boolean => {
    if (cnt !== bestCount) return cnt > bestCount;
    if (cpLen !== bestCpLen) return cpLen > bestCpLen;
    if (bestCount === 0) return true;
    return buf.compare(buf, bestStart, bestEnd, s, e) < 0;
  };

  for (const arr of groups.values()) {
    const m = arr.length;
    if (m < 2 || m < bestCount) continue;
    arr.sort(cmpLine);

    // Check whole-line exact duplicates and LCPs via monotonic stack
    const lcp = new Int32Array(m);
    for (let i = 1; i < m; i++) {
      const a = arr[i - 1];
      const b = arr[i];
      const kb = lcpBytes(buf, starts[a], ends[a], starts[b], ends[b]);
      lcp[i] = codePointLen(buf, starts[a], starts[a] + kb);
    }

    // Stack holds [start_idx_in_arr, lcp_cp_len, lcp_byte_len]
    const stI: number[] = [];
    const stCp: number[] = [];
    for (let i = 1; i <= m; i++) {
      const curCp = i < m ? lcp[i] : 0;
      let startIdx = i - 1;
      while (stCp.length > 0 && stCp[stCp.length - 1] > curCp) {
        const h = stCp.pop()!;
        const idx0 = stI.pop()!;
        const cnt = i - idx0;
        if (cnt >= 2 && h >= 8 && cnt >= bestCount) {
          const s = starts[arr[idx0]];
          // Find byte length for h code points
          let be = s;
          let cp = 0;
          const lim = ends[arr[idx0]];
          while (be < lim && cp < h) {
            be++;
            while (be < lim && (buf[be] & 0xc0) === 0x80) be++;
            cp++;
          }
          if (better(cnt, h, s, be)) {
            bestCount = cnt;
            bestCpLen = h;
            bestStart = s;
            bestEnd = be;
          }
        }
        startIdx = idx0;
      }
      if (curCp >= 8 && (stCp.length === 0 || stCp[stCp.length - 1] < curCp)) {
        stI.push(startIdx);
        stCp.push(curCp);
      }
    }
  }

  if (bestCount === 0) return EMPTY_OUT;
  return Buffer.concat([
    buf.subarray(bestStart, bestEnd),
    Buffer.from(`\n${bestCount}\n`),
  ]);
}

const EMPTY_OUT = Buffer.from('\n0\n');

const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(inDir)) {
  if (!f.endsWith('.in')) continue;
  const id = f.slice(0, -3);
  const res = solve(readFileSync(join(inDir, f)));
  writeFileSync(join(outDir, `${id}.out`), res);
}
