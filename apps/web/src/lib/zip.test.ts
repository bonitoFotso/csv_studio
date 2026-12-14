import { describe, expect, it } from 'vitest';
import { crc32, createZip, uniqueNames } from './zip.ts';

/** Relit les entrées d'une archive « stockée » via le répertoire central. */
function readZip(zip: Uint8Array): Array<{ name: string; text: string; crcOk: boolean }> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const endPos = zip.length - 22;
  expect(view.getUint32(endPos, true)).toBe(0x06054b50);
  const count = view.getUint16(endPos + 10, true);
  let pos = view.getUint32(endPos + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(pos, true)).toBe(0x02014b50);
    const crc = view.getUint32(pos + 16, true);
    const size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(zip.subarray(pos + 46, pos + 46 + nameLen));
    const localNameLen = view.getUint16(localOffset + 26, true);
    const data = zip.subarray(localOffset + 30 + localNameLen, localOffset + 30 + localNameLen + size);
    out.push({ name, text: new TextDecoder().decode(data), crcOk: crc32(data) === crc });
    pos += 46 + nameLen;
  }
  return out;
}

describe('zip', () => {
  it('crc32 de référence', () => {
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('archive relisible, noms UTF-8', () => {
    const enc = new TextEncoder();
    const zip = createZip([
      { name: 'résultat Douala.csv', data: enc.encode('a;b\n1;2\n') },
      { name: 'vide.csv', data: new Uint8Array() },
    ]);
    expect(readZip(zip)).toEqual([
      { name: 'résultat Douala.csv', text: 'a;b\n1;2\n', crcOk: true },
      { name: 'vide.csv', text: '', crcOk: true },
    ]);
  });

  it('uniqueNames', () => {
    expect(uniqueNames(['a.csv', 'A.csv', 'b', 'b'])).toEqual(['a.csv', 'A (2).csv', 'b', 'b (2)']);
  });
});
