import { parseStatement, processTransactions } from '@gpay-analyser/engine';
import type { ParseResult, ProcessedBatch } from '@gpay-analyser/engine';
import * as XLSX from 'xlsx';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ruleset } from './ruleset';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Local statement preview. The desktop extracts text/rows itself and runs the
 * shared engine, so the numbers shown before upload are produced by exactly the
 * same code as the Android app and the server.
 */

export async function extractPdfText(file: File): Promise<string> {
  const data = new Uint8Array(await file.arrayBuffer());
  const document = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const lines: string[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();

    const rows = new Map<number, Array<{ x: number; text: string }>>();
    for (const item of content.items) {
      if (!('str' in item) || typeof item.str !== 'string' || item.str.trim() === '') continue;
      const transform = (item as { transform: number[] }).transform;
      const y = Math.round(transform[5] / 3);
      const bucket = rows.get(y) ?? [];
      bucket.push({ x: transform[4], text: item.str });
      rows.set(y, bucket);
    }

    const ordered = [...rows.entries()].sort((a, b) => b[0] - a[0]);
    for (const [, cells] of ordered) {
      const text = cells
        .sort((a, b) => a.x - b.x)
        .map((c) => c.text.trim())
        .filter(Boolean)
        .join('  ');
      if (text) lines.push(text);
    }
    page.cleanup();
  }
  return lines.join('\n');
}

export async function readSpreadsheetRows(file: File): Promise<unknown[][]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];
  const sheet = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' });
}

export interface LocalPreview {
  parsed: ParseResult;
  batch: ProcessedBatch;
}

export async function previewStatement(file: File, account?: string): Promise<LocalPreview> {
  const name = file.name.toLowerCase();
  let parsed: ParseResult;

  if (name.endsWith('.pdf')) {
    const text = await extractPdfText(file);
    parsed = parseStatement({ fileName: file.name, text, account });
  } else if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.xlsm')) {
    const rows = await readSpreadsheetRows(file);
    parsed = parseStatement({ fileName: file.name, rows, account });
  } else {
    const text = await file.text();
    parsed = parseStatement({ fileName: file.name, text, account });
  }

  const batch = processTransactions(parsed.transactions, ruleset);
  return { parsed, batch };
}
