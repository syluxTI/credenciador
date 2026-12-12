import { IMPORT_MAX_COLUMNS, IMPORT_MAX_ROWS } from '@credenciador/shared';
import { parse as parseCsv } from 'csv-parse/sync';
import readXlsxFile from 'read-excel-file/node';
import { AppException } from '../../common/app-exception.js';
import { assertZipWithinLimits, isZip, ZipLimitError, type ZipLimits } from './zip-guard.js';

/** Resultado da leitura: somente VALORES (fórmulas nunca são avaliadas), tudo como texto. */
export interface ParsedSheet {
  fileType: 'XLSX' | 'CSV';
  sheetNames: string[];
  /** Aba lida; null para CSV. */
  sheetName: string | null;
  /** Linhas não vazias, numeradas em sequência (1 = primeira linha com conteúdo, normalmente o cabeçalho). */
  rows: { rowNumber: number; cells: string[] }[];
  columnCount: number;
}

export const XLSX_ZIP_LIMITS: ZipLimits = { maxEntries: 200, maxTotalUncompressedBytes: 60 * 1024 * 1024 };
/** Limite de tamanho de uma célula (após isto o arquivo é recusado). */
export const MAX_CELL_LENGTH = 2000;

const DELIMITERS = [';', ',', '\t', '|'] as const;
type Delimiter = (typeof DELIMITERS)[number];

const invalid = (message: string): AppException => new AppException('IMPORT_FILE_INVALID', 422, message);

export const XLS_GUIDANCE =
  'Formato não suportado. Abra a planilha no Excel e use "Salvar como" .xlsx ou .csv; depois envie o novo arquivo.';

/** Sem BOM: tenta UTF-8 estrito; se houver byte inválido assume Windows-1252 (Excel em português). */
export function decodeText(buffer: Uint8Array): string {
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(buffer.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function countOutsideQuotes(line: string, delimiter: string): number {
  let count = 0;
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === delimiter) count += 1;
  }
  return count;
}

/** Delimitador que aparece (fora de aspas) o mesmo número de vezes em todas as linhas da amostra. */
export function detectDelimiter(text: string): Delimiter {
  const sample = text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .slice(0, 20);
  let best: Delimiter = ';';
  let bestScore = 0;
  for (const delimiter of DELIMITERS) {
    const counts = sample.map((line) => countOutsideQuotes(line, delimiter));
    const first = counts[0] ?? 0;
    if (first === 0) continue;
    const score = first * (counts.every((count) => count === first) ? 1000 : 1);
    if (score > bestScore) {
      best = delimiter;
      bestScore = score;
    }
  }
  return best;
}

function cellToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return '';
}

/** Remove caracteres de controle (mantém tab/quebras, tratados na sanitização por campo). */
// eslint-disable-next-line no-control-regex -- justamente remove caracteres de controle
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function finalize(
  fileType: 'XLSX' | 'CSV',
  sheetNames: string[],
  sheetName: string | null,
  grid: unknown[][],
): ParsedSheet {
  const rows: ParsedSheet['rows'] = [];
  let columnCount = 0;
  grid.forEach((line, index) => {
    const cells = line.map((cell) => {
      const text = cellToText(cell).replace(CONTROL_CHARS, '').trim();
      if (text.length > MAX_CELL_LENGTH) {
        throw invalid(`A linha ${index + 1} tem uma célula com mais de ${MAX_CELL_LENGTH} caracteres. Confira o arquivo.`);
      }
      return text;
    });
    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
    if (cells.length === 0) return;
    columnCount = Math.max(columnCount, cells.length);
    rows.push({ rowNumber: rows.length + 1, cells });
  });
  if (rows.length === 0) throw invalid('O arquivo está vazio. Envie uma planilha com cabeçalho e ao menos uma linha.');
  if (columnCount > IMPORT_MAX_COLUMNS) {
    throw invalid(`A planilha tem mais de ${IMPORT_MAX_COLUMNS} colunas. Remova as colunas desnecessárias e envie de novo.`);
  }
  if (rows.length > IMPORT_MAX_ROWS + 1) {
    throw invalid(`A planilha tem mais de ${IMPORT_MAX_ROWS} linhas. Divida o arquivo em partes menores.`);
  }
  for (const row of rows) while (row.cells.length < columnCount) row.cells.push('');
  return { fileType, sheetNames, sheetName, rows, columnCount };
}

async function readXlsx(buffer: Buffer, sheetName?: string): Promise<ParsedSheet> {
  let names: string[];
  try {
    ({ names } = assertZipWithinLimits(buffer, XLSX_ZIP_LIMITS));
  } catch (error) {
    if (error instanceof ZipLimitError && (error.code === 'TOO_MANY_ENTRIES' || error.code === 'UNCOMPRESSED_TOO_LARGE')) {
      throw invalid('O arquivo descompactado é grande demais para ser uma planilha comum. Confira o arquivo.');
    }
    throw invalid('Não foi possível abrir a planilha: o arquivo está corrompido. Salve novamente como .xlsx.');
  }
  // Estrutura mínima do OOXML de planilha (um .docx, .zip qualquer ou .xlsm com outro formato não passam).
  if (!names.includes('[Content_Types].xml') || !names.includes('xl/workbook.xml')) {
    throw invalid('O arquivo não é uma planilha do Excel (.xlsx) válida. Salve novamente como .xlsx ou .csv.');
  }
  if (names.some((name) => /vbaProject\.bin$/i.test(name))) {
    throw invalid('Planilhas com macros (.xlsm) não são aceitas. Salve como .xlsx ou .csv, sem macros.');
  }
  let sheets: { sheet: string; data: unknown[][] }[];
  try {
    // parseNumber identidade: números chegam como o texto exato (CPF/CNPJ/códigos longos não perdem dígitos).
    sheets = await readXlsxFile(buffer, { parseNumber: (raw: string) => raw });
  } catch {
    throw invalid('Não foi possível ler a planilha. Salve novamente como .xlsx ou .csv e tente de novo.');
  }
  const sheetNames = sheets.map((item) => item.sheet);
  const chosen = sheetName === undefined ? sheets[0] : sheets.find((item) => item.sheet === sheetName);
  if (!chosen) throw invalid(`A aba "${sheetName ?? ''}" não existe neste arquivo.`);
  return finalize('XLSX', sheetNames, chosen.sheet, chosen.data);
}

function readCsv(buffer: Buffer): ParsedSheet {
  if (buffer.includes(0)) {
    throw invalid('O arquivo não é um CSV de texto válido. Exporte a planilha como "CSV (separado por vírgulas)" ou .xlsx.');
  }
  const text = decodeText(buffer);
  let records: string[][];
  try {
    records = parseCsv(text, {
      delimiter: detectDelimiter(text),
      bom: true,
      relax_quotes: true,
      relax_column_count: true,
      skip_empty_lines: true,
      to: IMPORT_MAX_ROWS + 2,
    });
  } catch {
    throw invalid('Não foi possível ler o CSV: confira se as aspas e separadores estão corretos.');
  }
  return finalize('CSV', [], null, records);
}

/**
 * Lê o arquivo conferindo extensão E conteúdo real. O conteúdo manda: um .xlsx que não é ZIP, ou um .csv binário,
 * é recusado com orientação.
 */
export async function readSpreadsheet(buffer: Buffer, fileName: string, sheetName?: string): Promise<ParsedSheet> {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (extension !== 'xlsx' && extension !== 'csv') throw invalid(XLS_GUIDANCE);
  if (buffer.length === 0) throw invalid('O arquivo está vazio.');
  if (extension === 'xlsx') {
    if (!isZip(buffer)) {
      // Assinatura OLE2 = .xls antigo renomeado.
      const ole = buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
      throw invalid(ole ? XLS_GUIDANCE : 'O conteúdo não corresponde a uma planilha .xlsx. Salve novamente como .xlsx ou .csv.');
    }
    return readXlsx(buffer, sheetName);
  }
  if (isZip(buffer)) throw invalid('Este arquivo é uma planilha do Excel com extensão .csv. Renomeie para .xlsx e envie de novo.');
  return readCsv(buffer);
}
