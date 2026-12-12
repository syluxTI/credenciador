import { strToU8, zipSync } from 'fflate';

/**
 * Gera um XLSX minimo "na mao" (ZIP + XML), sem depender de biblioteca de escrita.
 * Assim controlamos exatamente o tipo de cada celula (numero, data, formula, texto iniciado por '=').
 */
export interface FixtureCell {
  kind: 'string' | 'number' | 'date' | 'formula' | 'inline';
  value: string | number;
  /** Para formula: valor em cache gravado pelo Excel (<v>). */
  cached?: string | number;
}

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const columnName = (index: number): string => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};

export function buildSheetXml(rows: FixtureCell[][], sharedStrings: string[]): string {
  const xmlRows = rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      const ref = `${columnName(c)}${r + 1}`;
      switch (cell.kind) {
        case 'string': {
          let index = sharedStrings.indexOf(String(cell.value));
          if (index === -1) index = sharedStrings.push(String(cell.value)) - 1;
          return `<c r="${ref}" t="s"><v>${index}</v></c>`;
        }
        case 'inline':
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(String(cell.value))}</t></is></c>`;
        case 'number':
          return `<c r="${ref}"><v>${cell.value}</v></c>`;
        case 'date':
          return `<c r="${ref}" s="1"><v>${cell.value}</v></c>`; // s="1" -> estilo com numFmtId 14 (data)
        case 'formula':
          return typeof cell.cached === 'string'
            ? `<c r="${ref}" t="str"><f>${escapeXml(String(cell.value))}</f><v>${escapeXml(cell.cached)}</v></c>`
            : `<c r="${ref}"><f>${escapeXml(String(cell.value))}</f><v>${cell.cached ?? ''}</v></c>`;
      }
    });
    return `<row r="${r + 1}">${cells.join('')}</row>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows.join('')}</sheetData></worksheet>`;
}

export function buildXlsx(rows: FixtureCell[][], overrides: { sheetXml?: Uint8Array } = {}): Buffer {
  const sharedStrings: string[] = [];
  const sheetXml = buildSheetXml(rows, sharedStrings);
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ingressos" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
    'xl/sharedStrings.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('')}</sst>`,
    ),
    'xl/worksheets/sheet1.xml': overrides.sheetXml ?? strToU8(sheetXml),
  };
  return Buffer.from(zipSync(files, { level: 9 }));
}

/** Planilha de exemplo usada nos testes: cobre os casos chatos de uma importacao real. */
export function sampleRows(): FixtureCell[][] {
  const s = (value: string): FixtureCell => ({ kind: 'string', value });
  return [
    [s('nome'), s('cpf'), s('nascimento'), s('total'), s('observacao')],
    [
      s('Maria da Silva'),
      { kind: 'number', value: 12345678909 }, // CPF digitado como NUMERO (11 digitos)
      { kind: 'date', value: 36526 }, // serial do Excel para 2000-01-01, com estilo de data
      { kind: 'formula', value: '1+1', cached: 2 }, // formula: vale o valor em cache
      s('=HYPERLINK("http://evil.test","clique")'), // TEXTO iniciado por '=' (nao e formula)
    ],
    [
      s('João Conceição'),
      s('01234567890'), // CPF como TEXTO preserva o zero a esquerda
      s('31/12/1999'), // data digitada como texto
      { kind: 'formula', value: 'CONCATENATE("a","b")', cached: 'ab' },
      { kind: 'inline', value: '+5511999990000' },
    ],
    [
      s('Empresa Ltda'),
      { kind: 'number', value: 11222333000181 }, // CNPJ como numero (14 digitos)
      { kind: 'number', value: '1234567890123456789' }, // 19 digitos (> 2^53): perde precisao se virar number
      { kind: 'number', value: 0.1 },
      s('  com espacos  '),
    ],
  ];
}

/** Zip bomb: uma "planilha" cujo XML infla para `megabytes` MB (fica com poucos KB comprimida). */
export function buildZipBomb(megabytes: number): Buffer {
  const head = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`,
  );
  const tail = strToU8(`</sheetData></worksheet>`);
  const body = new Uint8Array(megabytes * 1024 * 1024).fill(0x20); // espacos: XML valido e MUITO compressivel
  const sheetXml = new Uint8Array(head.length + body.length + tail.length);
  sheetXml.set(head, 0);
  sheetXml.set(body, head.length);
  sheetXml.set(tail, head.length + body.length);
  return buildXlsx([[{ kind: 'string', value: 'x' }]], { sheetXml });
}

/** Mesmo ZIP, mas com o tamanho descomprimido FORJADO (cabecalho local + diretorio central). */
export function forgeUncompressedSize(zip: Buffer, entryName: string, fakeSize: number): Buffer {
  const out = Buffer.from(zip);
  const name = Buffer.from(entryName, 'utf8');
  let patched = 0;
  for (let i = 0; i + 46 < out.length; i += 1) {
    const signature = out.readUInt32LE(i);
    if (signature === 0x04034b50) {
      const nameLength = out.readUInt16LE(i + 26);
      if (out.subarray(i + 30, i + 30 + nameLength).equals(name)) {
        out.writeUInt32LE(fakeSize, i + 22);
        patched += 1;
      }
    } else if (signature === 0x02014b50) {
      const nameLength = out.readUInt16LE(i + 28);
      if (out.subarray(i + 46, i + 46 + nameLength).equals(name)) {
        out.writeUInt32LE(fakeSize, i + 24);
        patched += 1;
      }
    }
  }
  if (patched < 2) throw new Error(`entrada ${entryName} nao encontrada no ZIP`);
  return out;
}
