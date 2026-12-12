import { describe, expect, it } from 'vitest';
import {
  detectDocumentType,
  documentSchema,
  formatDocument,
  formatDocumentPartial,
  isValidCnpj,
  isValidCpf,
  isValidDocument,
  maskDocument,
  normalizeDocument,
  parseDocument,
  recoverDocument,
} from './document.js';

describe('CPF', () => {
  it.each(['529.982.247-25', '111.444.777-35', '12345678909', ' 123.456.789-09 '])('aceita %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });

  it.each(['123.456.789-00', '111.111.111-11', '000.000.000-00', '1234567890', '123456789091', 'abc.def.ghi-jk', ''])(
    'rejeita %s',
    (cpf) => {
      expect(isValidCpf(cpf)).toBe(false);
    },
  );
});

describe('CNPJ', () => {
  it.each(['11.222.333/0001-81', '11444777000161', '00.000.000/0001-91'])('aceita o numérico %s', (cnpj) => {
    expect(isValidCnpj(cnpj)).toBe(true);
  });

  it('aceita o CNPJ alfanumérico do exemplo oficial da Receita Federal', () => {
    expect(isValidCnpj('12.ABC.345/01DE-35')).toBe(true);
    expect(isValidCnpj('12abc34501de35')).toBe(true);
  });

  it.each(['11.222.333/0001-82', '12.ABC.345/01DE-36', '00000000000000', '12.ABC.345/01DE-3A', '1122233300018'])(
    'rejeita %s',
    (cnpj) => {
      expect(isValidCnpj(cnpj)).toBe(false);
    },
  );
});

describe('normalização e detecção', () => {
  it('remove máscara e põe em maiúsculas', () => {
    expect(normalizeDocument(' 12.abc.345/01de-35 ')).toBe('12ABC34501DE35');
    expect(normalizeDocument('529.982.247-25')).toBe('52998224725');
  });

  it('detecta o tipo pelo formato', () => {
    expect(detectDocumentType('529.982.247-25')).toBe('CPF');
    expect(detectDocumentType('11.222.333/0001-81')).toBe('CNPJ');
    expect(detectDocumentType('12.ABC.345/01DE-35')).toBe('CNPJ');
    expect(detectDocumentType('123')).toBeNull();
    expect(detectDocumentType('5299822472A')).toBeNull();
  });

  it('parseDocument só devolve documentos válidos', () => {
    expect(parseDocument('529.982.247-25')).toEqual({ document: '52998224725', type: 'CPF' });
    expect(parseDocument('11.222.333/0001-81')).toEqual({ document: '11222333000181', type: 'CNPJ' });
    expect(parseDocument('529.982.247-26')).toBeNull();
    expect(isValidDocument('qualquer coisa')).toBe(false);
  });
});

describe('formatação e máscara', () => {
  it('formata CPF e CNPJ completos', () => {
    expect(formatDocument('52998224725')).toBe('529.982.247-25');
    expect(formatDocument('11222333000181')).toBe('11.222.333/0001-81');
    expect(formatDocument('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
  });

  it('mascara sem vazar o documento', () => {
    expect(maskDocument('52998224725')).toBe('***.982.247-**');
    expect(maskDocument('11.222.333/0001-81')).toBe('**.222.333/0001-**');
    expect(maskDocument('123')).toBe('****');
    expect(maskDocument('123456789012345678')).not.toContain('1');
  });

  it('formata progressivamente durante a digitação', () => {
    expect(formatDocumentPartial('')).toBe('');
    expect(formatDocumentPartial('529')).toBe('529');
    expect(formatDocumentPartial('5299')).toBe('529.9');
    expect(formatDocumentPartial('5299822')).toBe('529.982.2');
    expect(formatDocumentPartial('52998224725')).toBe('529.982.247-25');
    expect(formatDocumentPartial('112223330001')).toBe('11.222.333/0001');
    expect(formatDocumentPartial('11222333000181')).toBe('11.222.333/0001-81');
    expect(formatDocumentPartial('12abc34501de35')).toBe('12.ABC.345/01DE-35');
    expect(formatDocumentPartial('112223330001819999')).toBe('11.222.333/0001-81');
  });
});

describe('recoverDocument (planilhas que perdem zeros à esquerda)', () => {
  it('devolve o documento como veio quando já é válido', () => {
    expect(recoverDocument('529.982.247-25')).toEqual({ document: '52998224725', type: 'CPF', recovered: false });
  });

  it('recompõe zeros à esquerda de CPF e CNPJ numéricos', () => {
    // 012.345.678-90 guardado como número vira 1234567890
    expect(recoverDocument('1234567890')).toEqual({ document: '01234567890', type: 'CPF', recovered: true });
    // 00.360.305/0001-04 guardado como número vira 360305000104
    expect(recoverDocument('360305000104')).toEqual({ document: '00360305000104', type: 'CNPJ', recovered: true });
  });

  it('não completa números curtos demais (ambíguos entre CPF e CNPJ)', () => {
    // "191" poderia ser o CPF 000.000.001-91 ou o CNPJ 00.000.000/0001-91: não se adivinha.
    expect(recoverDocument('191')).toBeNull();
  });

  it('não inventa documento quando nada é válido', () => {
    expect(recoverDocument('1234')).toBeNull();
    expect(recoverDocument('12ABC')).toBeNull();
    expect(recoverDocument('')).toBeNull();
  });
});

describe('documentSchema', () => {
  it('entrega a forma normalizada', () => {
    expect(documentSchema.parse(' 529.982.247-25 ')).toBe('52998224725');
    expect(documentSchema.parse('12.abc.345/01de-35')).toBe('12ABC34501DE35');
  });

  it('rejeita vazio e inválido com mensagem em pt-BR', () => {
    const empty = documentSchema.safeParse('   ');
    expect(empty.success).toBe(false);
    const invalid = documentSchema.safeParse('123.456.789-00');
    expect(invalid.success).toBe(false);
    if (!invalid.success) expect(invalid.error.issues[0]?.message).toBe('CPF ou CNPJ inválido');
  });
});

import { classifySearchTerm } from './document.js';

describe('classifySearchTerm', () => {
  it('documento completo vira busca exata', () => {
    expect(classifySearchTerm('529.982.247-25')).toEqual({ kind: 'document', document: '52998224725' });
    expect(classifySearchTerm('12.ABC.345/01DE-35')).toEqual({ kind: 'document', document: '12ABC34501DE35' });
  });
  it('prefixo de documento nunca vira busca por documento', () => {
    // prefixos só servem para igualdade EXATA com código de ingresso/pedido — nunca casam documento
    expect(classifySearchTerm('529.982').kind).toBe('code');
    expect(classifySearchTerm('52998')).toEqual({ kind: 'code', code: '52998' });
    expect(classifySearchTerm('52').kind).toBe('none');
  });
  it('códigos e nomes', () => {
    expect(classifySearchTerm('2605PTVIPJ')).toEqual({ kind: 'code', code: '2605PTVIPJ', name: '2605ptvipj' });
    expect(classifySearchTerm('  José da Silva ')).toEqual({ kind: 'name', name: 'jose da silva' });
    expect(classifySearchTerm('jo').kind).toBe('none');
  });
});
