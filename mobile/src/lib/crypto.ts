/**
 * Field encryption for on-device storage.
 *
 * AES-256-GCM from the audited @noble/ciphers package. The key lives in
 * expo-secure-store (Android Keystore backed), never in the SQLite file, so a
 * copy of the database alone cannot reveal narrations or notes.
 */
import { gcm } from '@noble/ciphers/aes';
import * as Crypto from 'expo-crypto';

const NONCE_BYTES = 12;

/** Android Keystore-backed randomness from expo-crypto. */
function randomBytes(length: number): Uint8Array {
  return Crypto.getRandomBytes(length);
}

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.length % 2 ? `0${hex}` : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function utf8Encode(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.codePointAt(i) ?? 0;
    if (code > 0xffff) i += 1; // surrogate pair already consumed
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const byte = bytes[i];
    if (byte < 0x80) {
      out += String.fromCharCode(byte);
      i += 1;
    } else if (byte < 0xe0) {
      out += String.fromCharCode(((byte & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if (byte < 0xf0) {
      out += String.fromCharCode(((byte & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f));
      i += 3;
    } else {
      const code =
        ((byte & 0x07) << 18) |
        ((bytes[i + 1] & 0x3f) << 12) |
        ((bytes[i + 2] & 0x3f) << 6) |
        (bytes[i + 3] & 0x3f);
      out += String.fromCodePoint(code);
      i += 4;
    }
  }
  return out;
}

export function generateKeyHex(): string {
  return toHex(Crypto.getRandomBytes(32));
}

/** Returns `nonceHex:cipherHex`, or null for empty input. */
export function encryptText(keyHex: string, plain: string | null | undefined): string | null {
  if (!plain) return null;
  const key = fromHex(keyHex);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = gcm(key, nonce);
  const sealed = cipher.encrypt(utf8Encode(plain));
  return `v1:${toHex(nonce)}:${toHex(sealed)}`;
}

export function decryptText(keyHex: string, payload: string | null | undefined): string {
  if (!payload) return '';
  if (!payload.startsWith('v1:')) return payload; // legacy plaintext row
  try {
    const [, nonceHex, cipherHex] = payload.split(':');
    const cipher = gcm(fromHex(keyHex), fromHex(nonceHex));
    return utf8Decode(cipher.decrypt(fromHex(cipherHex)));
  } catch {
    return '[unreadable — encryption key changed]';
  }
}
