import { m } from 'motion/react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';

/** Entrada suave a cada troca de página (MotionConfig reducedMotion="user" desliga o movimento quando pedido). */
export function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <m.div
      key={pathname}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
    >
      {children}
    </m.div>
  );
}
