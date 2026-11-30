import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/**
 * MCP_Endpoint 的应用层加密与指纹。
 *
 * - 加密：AES-256-GCM，随机 12 字节 IV，输出 base64(iv | authTag | ciphertext)
 * - 指纹：HMAC-SHA256(key, endpoint) 的十六进制串，用于不解密的唯一性比对
 * - 密钥：环境变量 DEVICE_ENDPOINT_ENC_KEY，必须解码为 32 字节。
 *   支持 64 位十六进制、44 位 base64、或 32 个字符的原始字符串（按字节计 32）。
 * - 不支持密钥轮换（待用户确认）；需要轮换时另写一次性迁移脚本。
 *
 * 本模块的错误信息与日志不得包含明文地址或密钥内容。
 */

export const ENDPOINT_KEY_ENV = 'DEVICE_ENDPOINT_ENC_KEY';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function decodeKey(raw: string): Buffer | null {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(raw)) {
    const b = Buffer.from(raw, 'base64');
    if (b.length === KEY_BYTES) return b;
  }
  const utf8 = Buffer.from(raw, 'utf8');
  return utf8.length === KEY_BYTES ? utf8 : null;
}

export function getEndpointKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = env[ENDPOINT_KEY_ENV];
  if (raw === undefined || raw === '') {
    throw new Error(`${ENDPOINT_KEY_ENV} is not set; it must be a 32-byte key (64 hex chars, 44 base64 chars, or 32 raw bytes)`);
  }
  const key = decodeKey(raw);
  if (!key) {
    throw new Error(`${ENDPOINT_KEY_ENV} has an invalid length; it must decode to exactly ${KEY_BYTES} bytes (64 hex chars, 44 base64 chars, or 32 raw bytes)`);
  }
  return key;
}

export function encryptEndpoint(plaintext: string, key: Buffer = getEndpointKey()): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

export function decryptEndpoint(ciphertext: string, key: Buffer = getEndpointKey()): string {
  const buf = Buffer.from(ciphertext, 'base64');
  if (buf.length < IV_BYTES + TAG_BYTES) {
    throw new Error('endpoint ciphertext is malformed');
  }
  const iv = buf.subarray(0, IV_BYTES);
  const tag = buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const data = buf.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('endpoint ciphertext failed authentication (wrong key or corrupted data)');
  }
}

export function fingerprintEndpoint(endpoint: string, key: Buffer = getEndpointKey()): string {
  return createHmac('sha256', key).update(endpoint, 'utf8').digest('hex');
}
