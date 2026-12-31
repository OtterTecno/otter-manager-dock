// ESM
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Extracts the tail UTF-8 text of a single-file `.log.tar.gz` archive created by `buildTarGz`.
 */
export function readTarGzTailUtf8(filePath, maxBytes = 256 * 1024) {
  const compressed = fs.readFileSync(filePath);
  const tarBuf = zlib.gunzipSync(compressed);
  if (tarBuf.length <= 512) return '';
  const sizeOctal = tarBuf.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
  const fileSize = parseInt(sizeOctal, 8);
  const end = Number.isFinite(fileSize) && fileSize > 0 ? Math.min(tarBuf.length, 512 + fileSize) : tarBuf.length;
  const contentBuf = tarBuf.subarray(512, end);
  if (contentBuf.length <= maxBytes) {
    return contentBuf.toString('utf8');
  }
  const text = contentBuf.subarray(contentBuf.length - maxBytes).toString('utf8');
  const nl = text.indexOf('\n');
  return nl >= 0 ? text.slice(nl + 1) : text;
}

/**
 * Builds a standard POSIX USTAR .tar.gz Buffer in pure Node.js (no shell commands).
 */
export function buildTarGz(files) {
  const chunks = [];
  for (const { name, content } of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const header = Buffer.alloc(512, 0);
    const safeName = path.basename(name).slice(0, 100);
    header.write(safeName, 0, 100, 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    const mtime = Math.floor(Date.now() / 1000).toString(8).padStart(11, '0');
    header.write(`${mtime}\0`, 136, 12, 'ascii');
    header.write('        ', 148, 8, 'ascii');
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i];
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');

    chunks.push(header, data);
    const remainder = data.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  chunks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(chunks));
}
