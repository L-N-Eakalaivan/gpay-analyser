/**
 * Minimal PDF text extractor for Android.
 *
 * There is no pdf.js in React Native, so this walks the PDF object structure,
 * inflates FlateDecode streams with pako and reads the text-showing operators.
 * It handles the layouts GPay and banks produce (text-based PDFs); scanned PDFs
 * need OCR and are rejected with a clear message.
 */
import { inflate } from 'pako';

// Byte -> codepoint is done by hand on purpose: Hermes ships only a UTF-8
// TextDecoder, so `new TextDecoder('latin1')` throws on Android at import time.
function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

/** ASCII85 decoder (reportlab and many banks wrap Flate streams in it). */
export function ascii85Decode(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let tuple = 0;
  let count = 0;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === 0x7e) break; // '~>' end marker
    if (ch <= 0x20) continue; // whitespace
    if (ch === 0x7a && count === 0) {
      out.push(0, 0, 0, 0); // 'z' shorthand
      continue;
    }
    if (ch < 0x21 || ch > 0x75) continue;
    tuple = tuple * 85 + (ch - 0x21);
    count += 1;
    if (count === 5) {
      out.push((tuple >> 24) & 0xff, (tuple >> 16) & 0xff, (tuple >> 8) & 0xff, tuple & 0xff);
      tuple = 0;
      count = 0;
    }
  }

  if (count > 1) {
    for (let i = count; i < 5; i += 1) tuple = tuple * 85 + 84;
    const bytes = [(tuple >> 24) & 0xff, (tuple >> 16) & 0xff, (tuple >> 8) & 0xff, tuple & 0xff];
    out.push(...bytes.slice(0, count - 1));
  }
  return new Uint8Array(out);
}

function decodeLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    i += 1;
    switch (next) {
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case '(': out += '('; break;
      case ')': out += ')'; break;
      case '\\': out += '\\'; break;
      case undefined: break;
      default:
        if (/[0-7]/.test(next)) {
          let octal = next;
          while (octal.length < 3 && /[0-7]/.test(raw[i + 1] ?? '')) {
            octal += raw[i + 1];
            i += 1;
          }
          out += String.fromCharCode(Number.parseInt(octal, 8));
        } else {
          out += next;
        }
    }
  }
  return out;
}

/** Extract readable text from a PDF content stream. */
export function textFromContentStream(content: string): string {
  let out = '';
  let i = 0;

  const readString = (): string | null => {
    if (content[i] !== '(') return null;
    let depth = 0;
    let start = i + 1;
    let j = i;
    while (j < content.length) {
      const ch = content[j];
      if (ch === '\\') {
        j += 2;
        continue;
      }
      if (ch === '(') depth += 1;
      if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          const raw = content.slice(start, j);
          i = j + 1;
          return decodeLiteral(raw);
        }
      }
      j += 1;
    }
    return null;
  };

  const readHexString = (): string | null => {
    if (content[i] !== '<') return null;
    const end = content.indexOf('>', i);
    if (end === -1) return null;
    const hex = content.slice(i + 1, end).replace(/[^0-9a-fA-F]/g, '');
    i = end + 1;
    let text = '';
    for (let k = 0; k + 1 < hex.length; k += 2) {
      text += String.fromCharCode(Number.parseInt(hex.slice(k, k + 2), 16));
    }
    return text;
  };

  while (i < content.length) {
    const ch = content[i];

    if (ch === '(' || ch === '<') {
      // Skip dictionaries (<<) so we do not treat them as hex strings.
      if (ch === '<' && content[i + 1] === '<') {
        i += 2;
        continue;
      }
      const value = ch === '(' ? readString() : readHexString();
      if (value !== null) {
        // Look ahead: only text-showing operators mean this is content.
        const rest = content.slice(i, i + 40);
        if (/^\s*(Tj|TJ|'|")/.test(rest) || /^\s*\]/.test(rest)) out += value;
        if (/^\s*\]\s*TJ/.test(rest)) out += value;
      } else {
        i += 1;
      }
      continue;
    }

    if (content.startsWith('T*', i) || content.startsWith('Td', i) || content.startsWith('TD', i)) {
      out += '\n';
      i += 2;
      continue;
    }
    if (content.startsWith('TJ', i) || content.startsWith('Tj', i)) {
      i += 2;
      continue;
    }
    // Large negative kerning in TJ arrays becomes a space.
    if (ch === '-' && /^-\d{3,}/.test(content.slice(i, i + 8))) {
      out += ' ';
    }

    i += 1;
  }

  return out;
}

/** Full pipeline: bytes -> objects -> inflated streams -> text. */
export function extractPdfText(bytes: Uint8Array): string {
  const raw = bytesToLatin1(bytes);
  if (!raw.startsWith('%PDF')) {
    throw new Error('This file is not a PDF.');
  }

  const chunks: string[] = [];
  const streamRegex = /stream\r?\n?([\s\S]*?)endstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(raw)) !== null) {
    const dictStart = raw.lastIndexOf('<<', match.index);
    const dictionary = dictStart >= 0 ? raw.slice(dictStart, match.index) : '';
    const body = match[1];

    const binary = new Uint8Array(body.length);
    for (let i = 0; i < body.length; i += 1) binary[i] = body.charCodeAt(i) & 0xff;

    let content = '';
    try {
      if (/\/ASCII85Decode/.test(dictionary)) {
        const decoded = ascii85Decode(binary);
        content = /\/FlateDecode/.test(dictionary)
          ? bytesToLatin1(inflate(decoded))
          : bytesToLatin1(decoded);
      } else if (/\/FlateDecode/.test(dictionary)) {
        content = bytesToLatin1(inflate(binary));
      } else if (!/\/Image|\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode/.test(dictionary)) {
        content = body;
      } else {
        continue;
      }
    } catch {
      continue;
    }

    if (/\bTj\b|\bTJ\b/.test(content)) {
      chunks.push(textFromContentStream(content));
    }
  }

  const text = chunks
    .join('\n')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  if (!text) {
    throw new Error(
      'No text layer found in this PDF. Scanned statements need OCR — import them on the desktop app instead.',
    );
  }
  return text;
}

/** base64 -> bytes, used by the document picker. */
export function base64ToBytes(base64: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const value = alphabet.indexOf(ch);
    if (value === -1) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}
