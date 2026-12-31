// ESM
import crypto from 'node:crypto';

/**
 * Derives a 32-byte AES-256 key from the shared agent secret.
 */
function deriveKey(sharedSecret) {
  return crypto.createHash('sha256').update(String(sharedSecret || '')).digest();
}

export function timingSafeKeyEquals(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Encrypts a JSON-serializable payload with AES-256-GCM and wraps it in a standard
 * 5-byte gRPC Length-Prefixed Message frame: [0x00][uint32BE length][iv:12][tag:16][ciphertext].
 */
export function encodeEncryptedGrpcFrame(data, sharedSecret) {
  const key = deriveKey(sharedSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const body = Buffer.concat([iv, tag, ciphertext]);

  const header = Buffer.alloc(5);
  header[0] = 0; // uncompressed gRPC frame
  header.writeUInt32BE(body.length, 1);
  return Buffer.concat([header, body]);
}

/**
 * Decodes and decrypts a 5-byte gRPC Length-Prefixed Message frame using AES-256-GCM.
 */
export function decodeEncryptedGrpcFrame(frameBuffer, sharedSecret) {
  if (!Buffer.isBuffer(frameBuffer) || frameBuffer.length < 5 + 28) {
    throw new Error('Frame gRPC inválido o incompleto');
  }
  const msgLen = frameBuffer.readUInt32BE(1);
  if (frameBuffer.length < 5 + msgLen) {
    throw new Error('Frame gRPC truncado');
  }
  const body = frameBuffer.subarray(5, 5 + msgLen);
  const iv = body.subarray(0, 12);
  const tag = body.subarray(12, 28);
  const ciphertext = body.subarray(28);

  const key = deriveKey(sharedSecret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}
