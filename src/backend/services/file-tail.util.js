// ESM
import fs from 'node:fs';

/**
 * Reads only the last `maxBytes` of a UTF-8 file so multi-MB log files never bloat Node.js RAM.
 */
export function readTailUtf8(filePath, maxBytes = 256 * 1024) {
  const stat = fs.statSync(filePath);
  if (stat.size === 0) return '';
  const readSize = Math.min(stat.size, maxBytes);
  const start = stat.size - readSize;
  const buf = Buffer.allocUnsafe(readSize);
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, buf, 0, readSize, start);
  } finally {
    fs.closeSync(fd);
  }
  const text = buf.toString('utf8');
  if (start > 0) {
    // Drop first partial line when reading mid-file
    const nl = text.indexOf('\n');
    return nl >= 0 ? text.slice(nl + 1) : text;
  }
  return text;
}
