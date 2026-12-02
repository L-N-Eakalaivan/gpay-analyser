/**
 * Unit tests for the on-device PDF text extractor.
 *
 * These build their inputs in memory on purpose: the repository ships no
 * statement files, real or synthetic, so nothing financial-shaped is ever
 * committed.
 *
 * Run: npm test
 */
import assert from 'node:assert/strict';
import {
  ascii85Decode,
  base64ToBytes,
  extractPdfText,
  textFromContentStream,
} from '../src/lib/pdfText';

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

test('base64 decodes to the original bytes', () => {
  const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]); // "%PDF-1.7"
  const base64 = Buffer.from(bytes).toString('base64');
  assert.deepEqual(Array.from(base64ToBytes(base64)), Array.from(bytes));
});

test('base64 ignores whitespace and newlines', () => {
  const base64 = Buffer.from('PDF text').toString('base64');
  const wrapped = `\n${base64.slice(0, 4)}\r\n${base64.slice(4)}\n`;
  assert.deepEqual(
    Array.from(base64ToBytes(wrapped)),
    Array.from(new TextEncoder().encode('PDF text')),
  );
});

test('ascii85 decodes full groups, expands z and stops at ~>', () => {
  // 'z' is the shorthand for four zero bytes.
  assert.deepEqual(Array.from(ascii85Decode(new TextEncoder().encode('z~>'))), [0, 0, 0, 0]);

  // Five '!' characters are the zero tuple as well.
  assert.deepEqual(Array.from(ascii85Decode(new TextEncoder().encode('!!!!!~>'))), [0, 0, 0, 0]);

  // Everything after the terminator is ignored.
  const withTrailer = ascii85Decode(new TextEncoder().encode('z~>ignored'));
  assert.deepEqual(Array.from(withTrailer), [0, 0, 0, 0]);

  // One group in, four bytes out.
  assert.equal(ascii85Decode(new TextEncoder().encode('!!!!!')).length, 4);
});

test('text-showing operators produce text, positioning does not', () => {
  const content = [
    'BT',
    '/F1 12 Tf',
    '(Invoice) Tj',
    '0 -14 Td',
    '[(Total)] TJ',
    'ET',
  ].join('\n');
  const text = textFromContentStream(content);
  assert.match(text, /Invoice/);
  assert.match(text, /Total/);
  // 'Td' moves the cursor, it is not text.
  assert.doesNotMatch(text, /Td|BT|ET|F1/);
});

test('escaped parentheses and octal escapes are decoded', () => {
  const text = textFromContentStream('BT (a\\(b\\)c) Tj (\\101\\102) Tj ET');
  assert.match(text, /a\(b\)c/);
  assert.match(text, /AB/);
});

test('hex strings are decoded', () => {
  const text = textFromContentStream('BT <48656c6c6f> Tj ET');
  assert.match(text, /Hello/);
});

test('rejects files that are not PDFs', () => {
  const bogus = new TextEncoder().encode('Date,Amount\n01/01/2026,100');
  assert.throws(() => extractPdfText(bogus), /not a PDF/);
});

test('a PDF with no readable text layer is reported, not invented', () => {
  const empty = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nstream\n\nendstream\n%%EOF');
  assert.throws(() => extractPdfText(empty), /No text layer/);
});

console.log('\nPDF extractor tests passed.');
