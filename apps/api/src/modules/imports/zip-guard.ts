import { Unzip, UnzipInflate } from 'fflate';

export interface ZipLimits {
  /** Um XLSX comum tem ~10-30 entradas (XMLs + rels). */
  maxEntries: number;
  /** Teto para o total DESCOMPRIMIDO (soma de todas as entradas). */
  maxTotalUncompressedBytes: number;
}

export type ZipLimitCode = 'NOT_A_ZIP' | 'TOO_MANY_ENTRIES' | 'UNCOMPRESSED_TOO_LARGE' | 'CORRUPT_ZIP';

export class ZipLimitError extends Error {
  constructor(
    readonly code: ZipLimitCode,
    message: string,
  ) {
    super(message);
    this.name = 'ZipLimitError';
  }
}

export function isZip(buffer: Uint8Array): boolean {
  return buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
}

/**
 * Protecao contra zip bomb ANTES de entregar o arquivo a biblioteca de XLSX (que descomprime tudo de uma vez).
 *
 * Nao confia nos tamanhos declarados no cabecalho do ZIP (sao forjaveis): infla de verdade, em streaming,
 * contando os bytes produzidos, e aborta assim que o teto e ultrapassado. A memoria usada fica limitada
 * ao bloco corrente (os dados inflados sao descartados).
 */
export function assertZipWithinLimits(
  buffer: Uint8Array,
  limits: ZipLimits,
): { entries: number; totalUncompressedBytes: number; names: string[] } {
  if (!isZip(buffer)) throw new ZipLimitError('NOT_A_ZIP', 'O arquivo nao e um ZIP/XLSX');

  let entries = 0;
  let total = 0;
  const names: string[] = [];

  const unzip = new Unzip((file) => {
    entries += 1;
    names.push(file.name);
    if (entries > limits.maxEntries) {
      throw new ZipLimitError('TOO_MANY_ENTRIES', `ZIP com mais de ${limits.maxEntries} entradas`);
    }
    file.ondata = (error, chunk) => {
      // O fflate captura excecoes lancadas aqui e as reentrega em `error`: repassa as nossas intactas.
      if (error) {
        throw error instanceof ZipLimitError
          ? error
          : new ZipLimitError('CORRUPT_ZIP', `ZIP corrompido: ${error.message}`);
      }
      total += chunk.length;
      if (total > limits.maxTotalUncompressedBytes) {
        throw new ZipLimitError(
          'UNCOMPRESSED_TOO_LARGE',
          `Conteudo descomprimido excede ${limits.maxTotalUncompressedBytes} bytes`,
        );
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate); // inflate sincrono: `ondata` roda dentro de push()

  // Blocos pequenos: limita o trabalho feito por push() mesmo com taxa de compressao de ~1000:1.
  const CHUNK = 16 * 1024;
  try {
    for (let offset = 0; offset < buffer.length; offset += CHUNK) {
      unzip.push(buffer.subarray(offset, offset + CHUNK), offset + CHUNK >= buffer.length);
    }
  } catch (error) {
    if (error instanceof ZipLimitError) throw error;
    throw new ZipLimitError('CORRUPT_ZIP', `ZIP invalido: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { entries, totalUncompressedBytes: total, names };
}
