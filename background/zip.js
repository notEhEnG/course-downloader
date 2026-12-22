'use strict';

// STORE streams the response straight to a seekable file. Only central
// directory metadata and the current chunk are retained in memory.
const ZipWriter = class {
  static #crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });

  static get zip64Threshold() { return 0xffffffff; }

  #file;
  #offset = 0;
  #entries = [];
  #files = new Set();
  #folders = new Set();
  #state = 'open';

  constructor(writable) {
    this.#file = writable;
  }

  #checkOpen() {
    if (this.#state !== 'open') throw new Error('The ZIP writer is ' + this.#state + '.');
  }

  #uniquePath(path) {
    if (typeof path !== 'string') throw new Error('Invalid ZIP path.');
    const parts = path.normalize('NFC').split('/');
    if (parts.some(part => !part || /[\\<>:"|?*\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]|[. ]$/.test(part) ||
        /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))) {
      throw new Error('Unsafe ZIP path. Use a relative file path without traversal.');
    }
    const name = parts.pop();
    const folders = [];
    let prefix = '';
    for (const part of parts) {
      prefix += part;
      const folder = prefix.toLowerCase();
      if (this.#files.has(folder)) throw new Error('ZIP folder conflicts with an existing file.');
      folders.push(folder);
      prefix += '/';
    }
    const split = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length;
    let candidate = prefix + name;
    for (let n = 2; this.#files.has(candidate.toLowerCase()) || this.#folders.has(candidate.toLowerCase()); n++) {
      candidate = prefix + name.slice(0, split) + ' (' + n + ')' + name.slice(split);
    }
    const bytes = new TextEncoder().encode(candidate);
    if (bytes.length > 0xffff) throw new Error('ZIP path exceeds 65,535 UTF-8 bytes.');
    return { path: candidate, name: bytes, folders };
  }

  async #write(bytes) {
    const end = this.#offset + bytes.byteLength;
    if (!Number.isSafeInteger(end)) throw new Error('ZIP exceeds the browser’s safe file size limit.');
    await this.#file.write(bytes);
    this.#offset = end;
  }

  // The local header reserves 20 bytes in case the stream reaches 4 GiB.
  // Replace the padding with a ZIP64 field only when needed. Central headers
  // include just the fields whose 32-bit slots contain sentinel values.
  #header(entry, central) {
    const { offset, size, name, crc, time, date } = entry;
    const large = size >= this.constructor.zip64Threshold;
    const far = central && offset >= this.constructor.zip64Threshold;
    const values = large ? [size, size] : [];
    if (far) values.push(offset);
    const extra = central ? (values.length ? 4 + values.length * 8 : 0) : 20;
    const fixed = central ? 46 : 30;
    const bytes = new Uint8Array(fixed + name.length + extra);
    const view = new DataView(bytes.buffer);
    const version = large || far ? 45 : 20;
    const shift = central ? 2 : 0;
    view.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
    if (central) {
      view.setUint16(4, version, true);
      view.setUint32(42, far ? 0xffffffff : offset, true);
    }
    view.setUint16(4 + shift, version, true);
    view.setUint16(6 + shift, 0x0800, true); // UTF-8, no data descriptor
    view.setUint16(10 + shift, time, true);
    view.setUint16(12 + shift, date, true);
    view.setUint32(14 + shift, crc, true);
    view.setUint32(18 + shift, large ? 0xffffffff : size, true);
    view.setUint32(22 + shift, large ? 0xffffffff : size, true);
    view.setUint16(26 + shift, name.length, true);
    view.setUint16(28 + shift, extra, true);
    bytes.set(name, fixed);
    if (extra) {
      const at = fixed + name.length;
      view.setUint16(at, values.length ? 0x0001 : 0xffff, true);
      view.setUint16(at + 2, extra - 4, true);
      values.forEach((value, i) => view.setBigUint64(at + 4 + i * 8, BigInt(value), true));
    }
    return bytes;
  }

  async add(path, readable, { signal, onChunk, expectedBytes } = {}) {
    this.#checkOpen();
    signal?.throwIfAborted();
    const { path: actual, name, folders } = this.#uniquePath(path);
    const offset = this.#offset;
    const reader = readable.getReader();
    const cancel = () => { reader.cancel().catch(() => {}); };
    this.#state = 'writing';
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      await this.#write(new Uint8Array(30 + name.length + 20));
      const start = this.#offset;
      let crc = 0xffffffff;
      while (true) {
        signal?.throwIfAborted();
        let chunk;
        try {
          chunk = await reader.read();
        } catch (cause) {
          // Distinguish a dropped stream from storage, validation and progress
          // failures. The caller can only retry after successful rollback.
          if (this.#offset !== start || signal?.aborted || cause?.fatal ||
              !['Error', 'TypeError', 'NetworkError'].includes(cause?.name)) throw cause;
          const failure = new Error('File transfer interrupted. Try again.', { cause });
          failure.interruptedBeforeData = true;
          throw failure;
        }
        const { done, value } = chunk;
        signal?.throwIfAborted();
        if (done) break;
        if (!(value instanceof Uint8Array)) throw new Error('Expected a binary file stream.');
        const table = ZipWriter.#crcTable;
        for (let i = 0; i < value.length; i++) crc = table[(crc ^ value[i]) & 255] ^ (crc >>> 8);
        await this.#write(value);
        if (onChunk) await onChunk(value.byteLength);
      }
      // A stream can close cleanly before delivering the promised bytes.
      // Check before committing its header so rollback also releases the name.
      const size = this.#offset - start;
      if (!size || (expectedBytes != null && size !== expectedBytes)) {
        throw new Error('Incomplete or empty file. Try again or open it in the course.');
      }
      const now = new Date();
      const entry = {
        offset, name, size, crc: ~crc >>> 0,
        date: (Math.max(0, Math.min(127, now.getFullYear() - 1980)) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
        time: (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
      };
      await this.#file.seek(offset);
      await this.#file.write(this.#header(entry, false));
      await this.#file.seek(this.#offset);
      signal?.throwIfAborted();
      this.#entries.push(entry);
      this.#files.add(actual.toLowerCase());
      for (const folder of folders) this.#folders.add(folder);
      return actual;
    } catch (error) {
      cancel();
      try {
        await this.#file.truncate(offset);
        await this.#file.seek(offset);
        this.#offset = offset;
      } catch (cause) {
        this.#state = 'unusable';
        const failure = new Error('Cannot roll back the ZIP file. Cancel and try again.', { cause });
        failure.fatal = true;
        throw failure;
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', cancel);
      reader.releaseLock();
      if (this.#state === 'writing') this.#state = 'open';
    }
  }

  async finish() {
    this.#checkOpen();
    this.#state = 'finishing';
    const offset = this.#offset;
    const count = this.#entries.length;
    for (const entry of this.#entries) await this.#write(this.#header(entry, true));
    const size = this.#offset - offset;
    const largeSize = size >= this.constructor.zip64Threshold;
    const largeOffset = offset >= this.constructor.zip64Threshold;
    const zip64 = largeSize || largeOffset || count >= 0xffff;
    const end = new Uint8Array((zip64 ? 76 : 0) + 22);
    const view = new DataView(end.buffer);
    if (zip64) {
      view.setUint32(0, 0x06064b50, true); // ZIP64 end of central directory
      view.setBigUint64(4, 44n, true);
      view.setUint16(12, 45, true);
      view.setUint16(14, 45, true);
      view.setBigUint64(24, BigInt(count), true);
      view.setBigUint64(32, BigInt(count), true);
      view.setBigUint64(40, BigInt(size), true);
      view.setBigUint64(48, BigInt(offset), true);
      view.setUint32(56, 0x07064b50, true); // ZIP64 locator
      view.setBigUint64(64, BigInt(this.#offset), true);
      view.setUint32(72, 1, true);
    }
    const at = end.length - 22;
    view.setUint32(at, 0x06054b50, true);
    view.setUint16(at + 8, Math.min(count, 0xffff), true);
    view.setUint16(at + 10, Math.min(count, 0xffff), true);
    view.setUint32(at + 12, largeSize ? 0xffffffff : size, true);
    view.setUint32(at + 16, largeOffset ? 0xffffffff : offset, true);
    await this.#write(end);
    await this.#file.truncate(this.#offset);
    await this.#file.close();
    this.#state = 'closed';
  }
};
