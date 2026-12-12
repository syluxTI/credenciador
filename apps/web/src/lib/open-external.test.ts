import { afterEach, describe, expect, it, vi } from 'vitest';
import { externalLinkProps, openExternal } from './open-external';

const URL_WA = 'https://wa.me/5561999990000?text=Oi';

function setStandalone(on: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: on, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
}

function setUserAgent(value: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value);
}

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('openExternal', () => {
  it('app instalado no Android: navega na própria janela e nunca abre janela', () => {
    setStandalone(true);
    setUserAgent(ANDROID);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const location = { href: '' };
    vi.stubGlobal('location', location);
    openExternal(URL_WA);
    expect(location.href).toBe(URL_WA);
    expect(open).not.toHaveBeenCalled();
    expect(externalLinkProps()).toEqual({});
  });

  it('app instalado no iPhone ou no computador: nova aba (a mesma janela não teria como voltar)', () => {
    setStandalone(true);
    setUserAgent(IPHONE);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openExternal(URL_WA);
    expect(open).toHaveBeenCalledWith(URL_WA, '_blank', 'noopener,noreferrer');
    expect(externalLinkProps()).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
  });

  it('navegador comum: nova aba com noopener', () => {
    setUserAgent(ANDROID);
    setStandalone(false);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openExternal(URL_WA);
    expect(open).toHaveBeenCalledWith(URL_WA, '_blank', 'noopener,noreferrer');
    expect(externalLinkProps()).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
  });
});
