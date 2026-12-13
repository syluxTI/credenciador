import { formatBRLCompact, type SsePayloads } from '@credenciador/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { BrandLogo, EnergyBar, ErrorState, HeroValue, OwlTile, Skeleton } from '@/design-system';
import { PersonPhoto } from '@/features/goal/components/PersonPhoto';
import { nextMilestoneText, productsLabel, toEnergyMilestones, windowLabelLong } from '@/features/goal/format';
import { useGoal, useRanking } from '@/features/goal/queries';
import { useSseEvent } from '@/lib/use-sse';
import { useWakeLock } from '@/lib/use-wake-lock';

/** Tamanho de projeto do telão; a tela inteira é uma escala desse quadro (16:9). */
const DESIGN_W = 1600;
const DESIGN_H = 900;
const CELEBRATION_MS = 20_000;

function useFitScale(): number {
  const compute = useCallback(() => Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H), []);
  const [scale, setScale] = useState(compute);
  useEffect(() => {
    const onResize = () => setScale(compute());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [compute]);
  return scale;
}

type Celebration = SsePayloads['meta:marco'];

function CelebrationOverlay({ celebration, onClose }: { celebration: Celebration; onClose: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, CELEBRATION_MS);
    return () => window.clearTimeout(timer);
  }, [celebration, onClose]);
  return (
    <button
      type="button"
      data-testid="celebration"
      aria-label="Marco atingido. Toque para fechar."
      onClick={onClose}
      className="absolute inset-0 z-10 flex animate-pop-in flex-col items-center justify-center gap-8 text-center"
      style={{ backgroundColor: 'var(--fg)', color: 'var(--canvas)' }}
    >
      <span className="text-[28px] font-bold uppercase tracking-[0.3em]">Marco atingido</span>
      <span className="text-[170px] font-extrabold leading-none tracking-tight">
        {formatBRLCompact(celebration.amountCents)}
      </span>
      <span className="max-w-[1300px] text-[64px] font-bold leading-tight">{celebration.prize}</span>
      <span className="text-[30px] font-semibold">{celebration.text}</span>
    </button>
  );
}

export default function WallboardPage() {
  useWakeLock();
  const scale = useFitScale();
  const goal = useGoal({ refetchInterval: 15_000 });
  const ranking = useRanking('ALL', 'VALUE', 5, 15_000);
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  useSseEvent('meta:marco', (payload) => setCelebration(payload));
  const closeCelebration = useCallback(() => setCelebration(null), []);

  const data = goal.data;
  const next = data ? nextMilestoneText(data) : null;
  const sale = data?.lastSale ?? null;
  const entries = ranking.data?.entries ?? [];

  return (
    <div
      className="t-escuro fixed inset-0 grid place-items-center overflow-hidden bg-canvas text-fg"
      data-testid="wallboard"
    >
      <div
        className="relative origin-center overflow-hidden"
        style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})`, flexShrink: 0 }}
      >
        {celebration ? <CelebrationOverlay celebration={celebration} onClose={closeCelebration} /> : null}

        <div className="grid h-full grid-cols-[830px_1fr] gap-12 p-16">
          <section className="flex min-w-0 flex-col">
            <div className="flex items-start justify-between">
              <BrandLogo brand="experience" height={44} />
              <span className="pt-2 text-[20px] text-fg-muted">
                {data && windowLabelLong(data.windowStart, data.windowEnd)
                  ? `Meta de ${windowLabelLong(data.windowStart, data.windowEnd)}`
                  : ''}
              </span>
            </div>

            {goal.isPending ? (
              <div aria-busy="true" aria-label="Carregando a meta" className="mt-16 flex flex-col gap-8">
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : goal.isError || !data ? (
              <div className="mt-16">
                <ErrorState title="Não foi possível carregar a meta" onRetry={() => void goal.refetch()} />
              </div>
            ) : (
              <>
                <HeroValue
                  size="tv"
                  eyebrow="Meta global"
                  value={formatBRLCompact(data.paidCents)}
                  className="mt-10"
                />
                {data.milestones.length > 0 ? (
                  <EnergyBar size="tv" paid={data.paidCents} milestones={toEnergyMilestones(data)} className="mt-12" />
                ) : (
                  <p className="mt-12 text-[24px] text-fg-muted">Os marcos da meta ainda não foram cadastrados.</p>
                )}

                <div
                  className="mt-auto flex items-center gap-6 rounded-3xl px-8 py-6"
                  style={{ backgroundColor: 'var(--oks)' }}
                  data-testid="wall-last-sale"
                >
                  {sale ? (
                    <>
                      {sale.sellerDisplayName ? (
                        <PersonPhoto name={sale.sellerDisplayName} photoUrl={sale.sellerPhotoUrl} size="lg" className="!size-16 !text-[22px]" />
                      ) : null}
                      <p className="min-w-0 flex-1 text-[32px] leading-tight">
                        {sale.sellerDisplayName ? (
                          <>
                            <b>{sale.sellerDisplayName}</b> acabou de vender {sale.productLabel.includes('+') ? '' : 'um '}
                            {sale.productLabel}
                          </>
                        ) : (
                          <>Nova venda de {sale.productLabel} no caixa</>
                        )}
                      </p>
                    </>
                  ) : (
                    <p className="flex-1 text-[28px] text-fg-muted">A primeira venda paga aparece aqui.</p>
                  )}
                  {next ? (
                    <p className="max-w-[260px] text-[20px] leading-snug text-fg-muted">
                      Faltam {next.remaining} para o {next.prize}
                    </p>
                  ) : null}
                </div>
              </>
            )}
          </section>

          <aside className="flex min-w-0 flex-col rounded-[40px] border border-line bg-surface p-10">
            <div className="flex items-center justify-between">
              <span className="text-[22px] font-bold uppercase tracking-[0.3em]" style={{ color: 'var(--act)' }}>
                Ranking
              </span>
              <OwlTile size="bar" bordered={false} />
            </div>
            {ranking.isPending ? (
              <div aria-busy="true" className="mt-8 flex flex-col gap-4">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : entries.length === 0 ? (
              <p className="mt-10 text-[24px] text-fg-muted">Ninguém vendeu ainda. O primeiro lugar está livre.</p>
            ) : (
              <ol className="mt-6 flex flex-col" aria-label="Top 5">
                {entries.map((entry) => (
                  <li key={entry.userId} className="flex items-center gap-5 border-b border-line py-5 last:border-0">
                    <span
                      className="grid size-11 shrink-0 place-items-center rounded-full text-[22px] font-bold"
                      style={
                        entry.position === 1
                          ? { backgroundColor: 'var(--fg)', color: 'var(--canvas)' }
                          : entry.position === 2
                            ? { backgroundColor: 'var(--t62)', color: 'var(--canvas)' }
                            : entry.position === 3
                              ? { backgroundColor: 'var(--t30)', color: 'var(--canvas)' }
                              : { color: 'var(--mu)' }
                      }
                    >
                      {entry.position}
                    </span>
                    <PersonPhoto name={entry.displayName} photoUrl={entry.photoUrl} size="lg" className="!size-[60px]" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[28px] font-bold">{entry.displayName}</span>
                      <span className="text-[20px] text-fg-muted">{productsLabel(entry.itemCount)}</span>
                    </span>
                    <span className="text-[30px] font-extrabold tabular-nums">{formatBRLCompact(entry.paidCents)}</span>
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-auto flex justify-end pt-6">
              <BrandLogo brand="brl" height={36} />
            </div>
          </aside>
        </div>
        <Link to="/inicio" className="absolute bottom-2 left-2 text-[12px] text-fg-subtle opacity-40 hover:opacity-100">
          Sair do telão
        </Link>
      </div>
    </div>
  );
}
