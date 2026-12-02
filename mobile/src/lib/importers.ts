/**
 * Statement import on Android.
 *
 * CSV, Excel and text-based PDFs are parsed entirely on the device with the
 * shared engine — no upload, no server required.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as XLSX from 'xlsx';
import { parseStatement, processTransactions } from '@gpay-analyser/engine';
import type { ParseResult, ProcessedBatch } from '@gpay-analyser/engine';
import { ruleset } from './ruleset';
import { base64ToBytes, extractPdfText } from './pdfText';
import { fingerprints, readCorrections } from './db';

export interface PickedFile {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
}

export interface PreparedImport {
  file: PickedFile;
  format: string;
  parsed: ParseResult;
  batch: ProcessedBatch;
}

export async function pickDocument(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.name ?? 'statement.csv',
    mimeType: asset.mimeType,
    size: asset.size,
  };
}

async function readBase64(uri: string): Promise<string> {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
}

export async function prepareImport(file: PickedFile, account?: string): Promise<PreparedImport> {
  const name = file.name.toLowerCase();
  let parsed: ParseResult;

  if (name.endsWith('.pdf')) {
    const bytes = base64ToBytes(await readBase64(file.uri));
    const text = extractPdfText(bytes);
    parsed = parseStatement({ fileName: file.name, text, account });
  } else if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.xlsm')) {
    const base64 = await readBase64(file.uri);
    const workbook = XLSX.read(base64, { type: 'base64', cellDates: true });
    const sheetName = workbook.SheetNames[0];
    const rows = sheetName
      ? XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: true, defval: '' })
      : [];
    parsed = parseStatement({ fileName: file.name, rows, account });
  } else {
    const text = await FileSystem.readAsStringAsync(file.uri);
    parsed = parseStatement({ fileName: file.name, text, account });
  }

  const batch = processTransactions(parsed.transactions, ruleset, {
    existing: fingerprints(),
    corrections: readCorrections(),
  });

  return { file, format: parsed.meta.format, parsed, batch };
}
