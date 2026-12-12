import { describe, expect, it } from 'vitest';
import { candidateVariants, extractQrCandidates, MAX_QR_CANDIDATES } from './external-qr.js';

describe('extractQrCandidates', () => {
  it('código puro: aparado, com espaços e quebras de linha nas pontas', () => {
    expect(extractQrCandidates('  2605PTVIPJ \n')).toContain('2605PTVIPJ');
    expect(extractQrCandidates('2605PTVIPJ')[0]).toBe('2605PTVIPJ');
  });
  it('preserva zeros à esquerda e letras (nunca converte para número)', () => {
    expect(extractQrCandidates('0430794')).toEqual(['0430794']);
    expect(extractQrCandidates('evento:000123456')).toContain('000123456');
  });
  it('minúsculas: o candidato mantém o texto e a variante em maiúsculas é comparada', () => {
    const c = extractQrCandidates('2605ptvipj');
    expect(c[0]).toBe('2605ptvipj');
    expect(candidateVariants(c[0] as string)).toEqual(['2605ptvipj', '2605PTVIPJ']);
    expect(candidateVariants('A337914E-A1C3-4B89-A90D-37B60AB3F0EB')).toContain('a337914e-a1c3-4b89-a90d-37b60ab3f0eb');
    expect(candidateVariants('430794')).toEqual(['430794']);
  });
  it('URL com o código na query (vários nomes de parâmetro) e no caminho (do fim para o começo)', () => {
    expect(extractQrCandidates('https://eventos.exemplo.test/checkin?inviteKey=2605PTVIPJ&x=1')).toContain('2605PTVIPJ');
    expect(extractQrCandidates('https://e.test/c?Invite_Key=22758953')).toContain('22758953');
    for (const name of ['invite', 'code', 'codigo', 'ticket', 'ingresso', 'key']) {
      expect(extractQrCandidates(`https://e.test/?${name}=ABC123`)).toContain('ABC123');
    }
    const c = extractQrCandidates('https://e.test/ingresso/evento-1/2605PTVIPJ');
    expect(c.indexOf('2605PTVIPJ')).toBeLessThan(c.indexOf('evento-1'));
    expect(c.indexOf('evento-1')).toBeLessThan(c.indexOf('ingresso'));
  });
  it('JSON com inviteKey/code/ticket, inclusive aninhado', () => {
    expect(extractQrCandidates('{"inviteKey":"2605PTVIPJ","evento":1}')).toContain('2605PTVIPJ');
    expect(extractQrCandidates('{"ticket":{"code":"22758953"}}')).toContain('22758953');
    expect(extractQrCandidates('{"x":')).not.toContain('x'); // JSON quebrado: sem campos
  });
  it('texto composto por | : ; ,', () => {
    for (const text of ['evento:2605PTVIPJ', '2605PTVIPJ|evento', 'a;2605PTVIPJ', 'x, 2605PTVIPJ']) {
      expect(extractQrCandidates(text)).toContain('2605PTVIPJ');
    }
  });
  it('tokens no meio de texto livre: 4 dígitos + 6 letras, 6 a 9 dígitos e UUID', () => {
    expect(extractQrCandidates('Ingresso 2605PTVIPJ confirmado')).toContain('2605PTVIPJ');
    expect(extractQrCandidates('No 430794!')).toContain('430794');
    const uuid = '3f2b8c1e-5a4d-4e7b-9c10-0a1b2c3d4e5f';
    expect(extractQrCandidates(`id=${uuid}`)).toContain(uuid);
    expect(extractQrCandidates('12345')).toEqual(['12345']); // curto demais para virar token (só o texto inteiro)
    expect(extractQrCandidates('1234567890')).toEqual(['1234567890']); // 10 dígitos: não é fatiado
  });
  it('token assinado (JWT) não gera candidato extra: só o texto inteiro', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJl';
    expect(extractQrCandidates(jwt)).toEqual([jwt]);
  });
  it('limites: vazio, texto gigante e quantidade de candidatos', () => {
    expect(extractQrCandidates('   ')).toEqual([]);
    expect(extractQrCandidates('A'.repeat(3000))).toEqual([]);
    const many = Array.from({ length: 100 }, (_, i) => `p${i}`).join('|');
    expect(extractQrCandidates(many)).toHaveLength(MAX_QR_CANDIDATES);
  });
  it('sem duplicatas', () => {
    const c = extractQrCandidates('2605PTVIPJ|2605PTVIPJ');
    expect(new Set(c).size).toBe(c.length);
  });

  it('códigos da Eduzz com números e letras misturados (261157YGHM) saem do meio de um texto', () => {
    expect(extractQrCandidates('261157YGHM')[0]).toBe('261157YGHM');
    expect(extractQrCandidates('Ingresso 261157YGHM GOLD')).toContain('261157YGHM');
    expect(extractQrCandidates('https://eduzz.com/ingresso/2611ADWMY0')).toContain('2611ADWMY0');
    expect(extractQrCandidates('evento=1|codigo 26116VEKNC|lote')).toContain('26116VEKNC');
  });
});
