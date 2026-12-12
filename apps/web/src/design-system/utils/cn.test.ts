import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('mantém a cor do texto junto com o tamanho tipográfico do design system', () => {
    const merged = cn('text-cta-text', 'text-title');
    expect(merged).toContain('text-cta-text');
    expect(merged).toContain('text-title');
  });

  it('resolve conflito entre tamanhos tipográficos próprios', () => {
    expect(cn('text-body', 'text-title')).toBe('text-title');
  });

  it('resolve conflito entre cores', () => {
    expect(cn('text-fg', 'text-cta-text')).toBe('text-cta-text');
  });
});
