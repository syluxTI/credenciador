/** Mola padrão do sistema (FAB, cartão do ingresso): docs/02 §3.6. */
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

/** Curvas e durações (em segundos) equivalentes aos tokens CSS. */
export const EASE_STANDARD = [0.2, 0.8, 0.2, 1] as const;
export const EASE_EMPHASIZED = [0.2, 0, 0, 1] as const;
export const EASE_EXIT = [0.4, 0, 1, 1] as const;
export const DURATION = { fast: 0.15, base: 0.22, slow: 0.36, page: 0.42 } as const;
