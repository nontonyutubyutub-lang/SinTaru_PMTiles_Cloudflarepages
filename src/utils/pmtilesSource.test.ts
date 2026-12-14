import test from 'node:test';
import assert from 'node:assert/strict';
import { ResilientPmtilesSource, hasValidPmtilesMagic } from './pmtilesSource';

function makeFakePmtilesBuffer(totalBytes: number): Uint8Array<ArrayBuffer> {
  const raw = new ArrayBuffer(totalBytes);
  const buf = new Uint8Array(raw);
  const magic = [0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73]; // "PMTiles"
  magic.forEach((b, idx) => {
    buf[idx] = b;
  });
  for (let i = magic.length; i < totalBytes; i++) {
    buf[i] = i % 251;
  }
  return buf;
}

test('ResilientPmtilesSource serves 206 Partial Content normally when Range works', async () => {
  const archive = makeFakePmtilesBuffer(32768);
  let calls = 0;

  const source = new ResilientPmtilesSource('/pola_ruang_purworejo.pmtiles', {
    fetchFn: async (_input, init) => {
      calls++;
      const rangeHeader = new Headers(init?.headers).get('Range');
      assert.equal(rangeHeader, 'bytes=0-16383');
      return new Response(archive.slice(0, 16384), {
        status: 206,
        headers: {
          'Content-Type': 'application/vnd.pmtiles',
          'Content-Range': 'bytes 0-16383/32768',
          ETag: '"abc"',
        },
      });
    },
  });

  const res = await source.getBytes(0, 16384);
  assert.equal(calls, 1);
  assert.equal(source.getMode(), 'range');
  assert.equal(res.data.byteLength, 16384);
  assert.equal(hasValidPmtilesMagic(res.data), true);
});

test('ResilientPmtilesSource falls back to in-memory slicing when CDN returns 200 OK instead of 206', async () => {
  const archive = makeFakePmtilesBuffer(24000);
  let fetchCount = 0;

  const source = new ResilientPmtilesSource('/pola_ruang_purworejo.pmtiles', {
    fetchFn: async () => {
      fetchCount++;
      return new Response(archive, {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.pmtiles' },
      });
    },
  });

  const head = await source.getBytes(0, 16384);
  assert.equal(head.data.byteLength, 16384);
  assert.equal(source.getMode(), 'memory-fallback');

  const tail = await source.getBytes(16384, 4096);
  assert.equal(tail.data.byteLength, 4096);
  assert.equal(new Uint8Array(tail.data)[0], archive[16384]);
  assert.equal(fetchCount, 1, 'subsequent slices must come from in-memory buffer without extra fetches');
});

test('ResilientPmtilesSource falls back to clean GET when 206 Range payload is corrupted by edge compression', async () => {
  const archive = makeFakePmtilesBuffer(20000);
  const requests: Array<string | null> = [];

  const source = new ResilientPmtilesSource('/pola_ruang_purworejo.pmtiles', {
    fetchFn: async (_input, init) => {
      const range = new Headers(init?.headers).get('Range');
      requests.push(range);
      if (range) {
        // Simulasikan payload gzip/terpotong yang magic bytes-nya bukan "PMTiles"
        const corrupt = new Uint8Array(new ArrayBuffer(8));
        corrupt.set([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);
        return new Response(corrupt, {
          status: 206,
          headers: { 'Content-Type': 'application/octet-stream' },
        });
      }
      return new Response(archive, {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.pmtiles' },
      });
    },
  });

  const head = await source.getBytes(0, 16384);
  assert.equal(source.getMode(), 'memory-fallback');
  assert.equal(hasValidPmtilesMagic(head.data), true);
  assert.deepEqual(requests, ['bytes=0-16383', null]);
});

test('ResilientPmtilesSource throws clear diagnostic error when SPA fallback returns HTML', async () => {
  const source = new ResilientPmtilesSource('/pola_ruang_purworejo.pmtiles', {
    fetchFn: async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
  });

  await assert.rejects(
    () => source.getBytes(0, 16384),
    /server mengembalikan HTML/i
  );
});
