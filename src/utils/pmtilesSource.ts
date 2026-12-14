import type { RangeResponse, Source } from 'pmtiles';

const PMTILES_MAGIC = [0x50, 0x4d, 0x54, 0x69, 0x6c, 0x65, 0x73]; // "PMTiles"

export function hasValidPmtilesMagic(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < PMTILES_MAGIC.length) return false;
  const view = new Uint8Array(buffer, 0, PMTILES_MAGIC.length);
  for (let i = 0; i < PMTILES_MAGIC.length; i++) {
    if (view[i] !== PMTILES_MAGIC[i]) return false;
  }
  return true;
}

export function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const lower = contentType.toLowerCase();
  return lower.includes('text/html') || lower.includes('application/xhtml+xml');
}

export type FetchLike = typeof fetch;

export interface ResilientPmtilesSourceOptions {
  fetchFn?: FetchLike;
  customHeaders?: HeadersInit;
  credentials?: RequestCredentials;
}

/**
 * Custom PMTiles Source yang tahan terhadap perilaku edge CDN (seperti Cloudflare Pages):
 * 1. Mengutamakan HTTP Range Request (206 Partial Content) untuk hemat bandwidth.
 * 2. Mendeteksi respons HTML (SPA fallback 404) dan mengembalikan pesan error yang jelas.
 * 3. Jika CDN mengembalikan 200 OK, menghapus Content-Length karena kompresi otomatis,
 *    memicu ETag mismatch, atau merusak slice Range, otomatis beralih ke fallback
 *    pengunduhan penuh 1x ke memori lalu melakukan slice secara lokal.
 */
export class ResilientPmtilesSource implements Source {
  public readonly url: string;
  private readonly fetchFn: FetchLike;
  private readonly customHeaders: Headers;
  private readonly credentials?: RequestCredentials;
  private readonly chromeWindowsNoCache: boolean;

  private useMemoryFallback = false;
  private fullBuffer: ArrayBuffer | null = null;
  private fullBufferPromise: Promise<ArrayBuffer> | null = null;
  private mode: 'range' | 'memory-fallback' = 'range';

  constructor(url: string, options?: ResilientPmtilesSourceOptions) {
    this.url = url;
    this.fetchFn = options?.fetchFn ?? fetch.bind(globalThis);
    this.customHeaders = new Headers(options?.customHeaders);
    this.credentials = options?.credentials;

    let ua = '';
    if (typeof globalThis !== 'undefined' && 'navigator' in globalThis) {
      ua = globalThis.navigator?.userAgent ?? '';
    }
    const isWindows = ua.includes('Windows');
    const isChromium = /Chrome|Chromium|Edg|OPR|Brave/.test(ua);
    this.chromeWindowsNoCache = isWindows && isChromium;
  }

  public getKey(): string {
    return this.url;
  }

  public getMode(): 'range' | 'memory-fallback' {
    return this.mode;
  }

  public reset(): void {
    this.useMemoryFallback = false;
    this.fullBuffer = null;
    this.fullBufferPromise = null;
    this.mode = 'range';
  }

  private sliceFromBuffer(buffer: ArrayBuffer, offset: number, length: number): RangeResponse {
    const safeStart = Math.max(0, Math.min(offset, buffer.byteLength));
    const safeEnd = Math.max(safeStart, Math.min(offset + length, buffer.byteLength));
    return {
      data: buffer.slice(safeStart, safeEnd),
    };
  }

  private async loadFullArchiveBuffer(signal?: AbortSignal): Promise<ArrayBuffer> {
    if (this.fullBuffer) {
      return this.fullBuffer;
    }

    if (!this.fullBufferPromise) {
      this.fullBufferPromise = (async () => {
        const headers = new Headers(this.customHeaders);
        const response = await this.fetchFn(this.url, {
          headers,
          credentials: this.credentials,
          cache: 'no-store',
        });

        const contentType = response.headers.get('Content-Type');
        if (isHtmlContentType(contentType)) {
          throw new Error(
            `File arsip PMTiles tidak ditemukan di "${this.url}" (server mengembalikan HTML, bukan berkas biner).`
          );
        }

        if (!response.ok) {
          throw new Error(`Gagal mengunduh arsip PMTiles "${this.url}" (HTTP ${response.status}).`);
        }

        const buffer = await response.arrayBuffer();
        if (!hasValidPmtilesMagic(buffer)) {
          throw new Error(
            `Respons dari "${this.url}" bukan format arsip PMTiles v3 yang valid.`
          );
        }

        this.fullBuffer = buffer;
        this.useMemoryFallback = true;
        this.mode = 'memory-fallback';
        return buffer;
      })().catch((err) => {
        this.fullBufferPromise = null;
        throw err;
      });
    }

    if (signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }

    return this.fullBufferPromise;
  }

  public async getBytes(
    offset: number,
    length: number,
    signal?: AbortSignal,
    etag?: string
  ): Promise<RangeResponse> {
    if (this.useMemoryFallback) {
      const buffer = await this.loadFullArchiveBuffer(signal);
      return this.sliceFromBuffer(buffer, offset, length);
    }

    const headers = new Headers(this.customHeaders);
    headers.set('Range', `bytes=${offset}-${offset + length - 1}`);

    let response: Response;
    try {
      response = await this.fetchFn(this.url, {
        signal,
        headers,
        credentials: this.credentials,
        cache: this.chromeWindowsNoCache ? 'no-store' : undefined,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      const fullBuffer = await this.loadFullArchiveBuffer(signal);
      return this.sliceFromBuffer(fullBuffer, offset, length);
    }

    const contentType = response.headers.get('Content-Type');
    if (isHtmlContentType(contentType)) {
      throw new Error(
        `File arsip PMTiles tidak ditemukan di "${this.url}" (server mengembalikan HTML, bukan berkas biner).`
      );
    }

    if (response.status === 404) {
      throw new Error(`File arsip PMTiles tidak ditemukan (HTTP 404) di "${this.url}".`);
    }

    // Jika server mengembalikan 416 pada offset 0 (file lebih kecil dari 16KB), coba cek Content-Range
    if (offset === 0 && response.status === 416) {
      const contentRange = response.headers.get('Content-Range');
      if (contentRange && contentRange.startsWith('bytes */')) {
        const totalSize = Number(contentRange.slice(8));
        if (Number.isFinite(totalSize) && totalSize > 0) {
          const retryHeaders = new Headers(this.customHeaders);
          retryHeaders.set('Range', `bytes=0-${totalSize - 1}`);
          response = await this.fetchFn(this.url, {
            signal,
            headers: retryHeaders,
            credentials: this.credentials,
            cache: 'reload',
          });
        }
      }
    }

    // Jika server mengembalikan 200 OK (mengabaikan Range header, umum di beberapa konfigurasi CDN/proxy)
    if (response.status === 200) {
      if (offset === 0) {
        const wholeBuffer = await response.arrayBuffer();
        if (!hasValidPmtilesMagic(wholeBuffer)) {
          // Kemungkinan terkompresi/rusak saat dikirim; coba load ulang bersih tanpa Range
          const cleanBuffer = await this.loadFullArchiveBuffer(signal);
          return this.sliceFromBuffer(cleanBuffer, offset, length);
        }
        this.fullBuffer = wholeBuffer;
        this.useMemoryFallback = true;
        this.mode = 'memory-fallback';
        return this.sliceFromBuffer(wholeBuffer, offset, length);
      }

      const fullBuffer = await this.loadFullArchiveBuffer(signal);
      return this.sliceFromBuffer(fullBuffer, offset, length);
    }

    // Deteksi anomaly Range lain pada CDN (416 lanjutan, status >= 400 selain 404, atau ETag berubah)
    let responseEtag = response.headers.get('Etag');
    if (responseEtag && responseEtag.startsWith('W/')) {
      responseEtag = null;
    }

    const hasEtagMismatch = Boolean(etag && responseEtag && responseEtag !== etag);
    if (response.status === 416 || hasEtagMismatch || response.status >= 400) {
      const fullBuffer = await this.loadFullArchiveBuffer(signal);
      return this.sliceFromBuffer(fullBuffer, offset, length);
    }

    const data = await response.arrayBuffer();

    // Validasi ukuran & magic bytes pada header awal untuk mendeteksi kompresi edge yang merusak byte offset
    if (
      data.byteLength > length ||
      (offset === 0 && !hasValidPmtilesMagic(data))
    ) {
      const fullBuffer = await this.loadFullArchiveBuffer(signal);
      return this.sliceFromBuffer(fullBuffer, offset, length);
    }

    return {
      data,
      etag: responseEtag || undefined,
      cacheControl: response.headers.get('Cache-Control') || undefined,
      expires: response.headers.get('Expires') || undefined,
    };
  }
}
