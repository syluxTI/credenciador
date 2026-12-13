import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export const THEME_STORAGE_KEY = 'credenciador.tema';
/** Cores da barra do navegador por tema (iguais às de public/tema-inicial.js e do index.html). */
export const THEME_COLORS = { light: '#f0eee6', dark: '#08080a' } as const;

function isPreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function readStoredTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

function storeTheme(value: ThemePreference): void {
  try {
    if (value === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // storage indisponível: o tema vale só nesta sessão
  }
}

/** Tema efetivo: "Sistema" segue o SO (sem preferência clara do SO, vale o escuro, padrão do HorsePass). */
export function resolveTheme(value: ThemePreference): 'light' | 'dark' {
  if (value !== 'system') return value;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches === true ? 'light' : 'dark';
}

/** Aplica data-theme (sempre o tema efetivo; o CSS escuro é o padrão) e sincroniza as metas theme-color. */
export function applyTheme(value: ThemePreference): void {
  const effective = resolveTheme(value);
  document.documentElement.setAttribute('data-theme', effective);
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', THEME_COLORS[effective]);
  });
}

let current: ThemePreference = readStoredTheme();
const listeners = new Set<() => void>();

/** Define o tema: persiste (com try/catch), aplica no documento e avisa quem o usa. */
export function setThemePreference(value: ThemePreference): void {
  current = value;
  storeTheme(value);
  applyTheme(value);
  listeners.forEach((listener) => listener());
}

/** Chamado uma vez no boot: aplica o tema salvo e acompanha o tema do sistema quando a preferência é "system". */
export function initTheme(): void {
  current = readStoredTheme();
  applyTheme(current);
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (current === 'system') applyTheme('system');
  });
}

/** Preferência de tema compartilhada por todos os componentes. */
export function useTheme(): { theme: ThemePreference; setTheme: (value: ThemePreference) => void } {
  const theme = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => 'system' as const,
  );
  return { theme, setTheme: setThemePreference };
}
