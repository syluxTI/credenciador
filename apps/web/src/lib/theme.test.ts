import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, resolveTheme, THEME_COLORS } from './theme';

function stubSystem(light: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('light') ? light : !light,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
  document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
});

describe('tema', () => {
  it('cores do theme-color do HorsePass', () => {
    expect(THEME_COLORS).toEqual({ light: '#f0eee6', dark: '#08080a' });
  });

  it('"Sistema" segue o SO e cai no escuro quando o SO não pede claro', () => {
    stubSystem(true);
    expect(resolveTheme('system')).toBe('light');
    stubSystem(false);
    expect(resolveTheme('system')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
  });

  it('applyTheme grava data-theme e a meta theme-color do tema efetivo', () => {
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.append(meta);
    stubSystem(true);
    applyTheme('system');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(meta.getAttribute('content')).toBe('#f0eee6');
    applyTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(meta.getAttribute('content')).toBe('#08080a');
  });
});
