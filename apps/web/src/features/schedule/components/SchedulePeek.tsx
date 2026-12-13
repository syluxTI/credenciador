import { CalendarDays, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorState, IconButton, LivePulse, MotionRoot, Skeleton, cn } from '@/design-system';
import { useSession } from '@/features/auth/session';
import { useSchedule } from '../api';

/**
 * Cronograma em folha lateral, no formato de uma notificação que entra pela direita.
 *
 * O fundo usa a refração de `exemplos/modal`: o que está atrás continua visível, distorcido pela
 * lente e desfocado — vidro líquido de verdade, não um retângulo translúcido. O movimento é o do
 * DS §07 (entrada rápida, chegada longa), com um leve deslocamento lateral para parecer orgânico.
 */
export function SchedulePeek() {
  const [aberto, setAberto] = useState(false);
  const { roles } = useSession();
  const cronograma = useSchedule();

  return (
    <MotionRoot>
      <Dialog.Root open={aberto} onOpenChange={setAberto}>
        <Dialog.Trigger asChild>
          <IconButton variant="glass" label="Ver o cronograma" icon={<CalendarDays />} />
        </Dialog.Trigger>

        <AnimatePresence>
          {aberto ? (
            <Dialog.Portal forceMount>
              {/* Só escurece de leve: a graça é continuar enxergando a tela por trás do vidro. */}
              <Dialog.Overlay asChild forceMount>
                <m.div
                  className="fixed inset-0 z-(--z-overlay) bg-[color-mix(in_srgb,var(--canvas)_45%,transparent)]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                />
              </Dialog.Overlay>

              <Dialog.Content asChild forceMount aria-describedby={undefined}>
                <m.aside
                  className={
                    'refracao fixed top-3 right-3 bottom-3 z-(--z-modal) flex w-[min(100%-1.5rem,23rem)] flex-col ' +
                    'overflow-hidden rounded-2xl border border-(--glass-border) bg-[color-mix(in_srgb,var(--canvas)_55%,transparent)] ' +
                    'shadow-[var(--glass-inner),var(--glass-shadow)] outline-none'
                  }
                  initial={{ x: 32, opacity: 0, scale: 0.98 }}
                  animate={{ x: 0, opacity: 1, scale: 1 }}
                  exit={{ x: 24, opacity: 0, scale: 0.99 }}
                  transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                >
                  <header className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
                    <div className="min-w-0">
                      <Dialog.Title className="text-title text-fg">Cronograma</Dialog.Title>
                      <p className="truncate text-caption text-fg-muted">
                        {cronograma.data?.eventName ?? 'Evento'}
                      </p>
                    </div>
                    <Dialog.Close asChild>
                      <IconButton size="sm" variant="ghost" label="Fechar o cronograma" icon={<X />} />
                    </Dialog.Close>
                  </header>

                  <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
                    {cronograma.isPending ? (
                      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Carregando o cronograma">
                        <Skeleton className="h-12 w-full rounded-lg" />
                        <Skeleton className="h-12 w-full rounded-lg" />
                        <Skeleton className="h-12 w-full rounded-lg" />
                      </div>
                    ) : cronograma.isError ? (
                      <ErrorState onRetry={() => void cronograma.refetch()} />
                    ) : (
                      <div className="flex flex-col gap-5">
                        {cronograma.data.days.map((dia) => (
                          <section key={dia.date} className="flex flex-col gap-1">
                            <h3 className="eyebrow sticky top-0 bg-[color-mix(in_srgb,var(--canvas)_80%,transparent)] py-1">
                              {dia.label} · {dia.weekdayLabel}
                              {dia.isToday ? ' · hoje' : ''}
                            </h3>
                            {dia.items.length === 0 ? (
                              <p className="text-body text-fg-muted">Nada marcado.</p>
                            ) : (
                              <ul className="flex flex-col">
                                {dia.items.map((item) => (
                                  <li
                                    key={item.id}
                                    className={cn(
                                      'flex items-baseline gap-3 border-t border-line py-2 first:border-t-0',
                                      item.isHighlight && 'text-fg',
                                    )}
                                  >
                                    <span className="w-12 shrink-0 text-caption font-tabular text-fg-muted">
                                      {item.startTime}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-body text-fg">{item.title}</span>
                                      {item.speaker || item.location ? (
                                        <span className="block truncate text-caption text-fg-muted">
                                          {[item.speaker, item.location].filter(Boolean).join(' · ')}
                                        </span>
                                      ) : null}
                                    </span>
                                    {item.isNow ? <LivePulse label="Agora" /> : null}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </section>
                        ))}
                      </div>
                    )}
                  </div>

                  {roles.includes('ADMIN') ? (
                    <footer className="border-t border-(--glass-border) px-5 py-3">
                      <Link
                        to="/painel/cronograma"
                        onClick={() => setAberto(false)}
                        className="text-label text-fg-muted underline-offset-4 hover:underline"
                      >
                        Editar o cronograma
                      </Link>
                    </footer>
                  ) : null}
                </m.aside>
              </Dialog.Content>
            </Dialog.Portal>
          ) : null}
        </AnimatePresence>
      </Dialog.Root>
    </MotionRoot>
  );
}
