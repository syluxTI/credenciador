import { parseBRLToCents, type GoalStatus, type Milestone } from '@credenciador/shared';
import { Settings2, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useState, type FormEvent } from 'react';
import {
  Button,
  EnergyBar,
  Field,
  IconButton,
  Input,
  MotionRoot,
  cn,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { brl, brlShort } from '@/features/panel/helpers';
import { situacaoDoMarco, type SituacaoMarco } from '../format';
import { useCreateMilestone, useDeleteMilestone } from '../queries';

const CORES: Record<SituacaoMarco, string> = {
  sucesso: 'border-(--success) bg-success-soft text-success-text',
  falha: 'border-(--danger) bg-danger-soft text-danger-text',
  andamento: 'border-line bg-surface-muted text-fg-muted',
};

const ROTULOS: Record<SituacaoMarco, string> = {
  sucesso: 'atingido',
  falha: 'não atingido',
  andamento: 'em andamento',
};

/** Pílula do marco: nome, valor e a cor da situação. */
function PilulaMarco({
  marco,
  situacao,
  onRemover,
}: {
  marco: Milestone;
  situacao: SituacaoMarco;
  onRemover?: () => void;
}) {
  return (
    <span
      data-marco={situacao}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border py-1 pl-3',
        onRemover ? 'pr-1' : 'pr-3',
        CORES[situacao],
      )}
    >
      <span className="text-label text-fg">{marco.prize}</span>
      <span className="text-label font-tabular">{brlShort(marco.amountCents)}</span>
      <span className="sr-only">{ROTULOS[situacao]}</span>
      {onRemover ? (
        <IconButton
          size="sm"
          variant="ghost"
          label={`Remover o marco ${marco.prize}`}
          icon={<X />}
          onClick={onRemover}
        />
      ) : null}
    </span>
  );
}

/**
 * Meta do evento na Visão geral: a barra de energia e, atrás da engrenagem, o acordeão que
 * cadastra os marcos. A aba "Meta" do menu lateral deixou de existir — o que ela fazia está aqui.
 */
export function GoalPanel({ meta }: { meta: GoalStatus }) {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState('');
  const [premio, setPremio] = useState('');
  const [erro, setErro] = useState<string | undefined>();
  const criar = useCreateMilestone();
  const remover = useDeleteMilestone();

  const marcos = [...meta.milestones].sort((a, b) => a.amountCents - b.amountCents);

  const adicionar = (evento: FormEvent) => {
    evento.preventDefault();
    const cents = parseBRLToCents(valor);
    if (cents === null || cents <= 0) return setErro('Informe um valor válido em reais.');
    if (premio.trim().length < 2) return setErro('Informe o prêmio.');
    setErro(undefined);
    criar.mutate(
      { amountCents: cents, prize: premio.trim() },
      {
        onSuccess: () => {
          notify.success('Marco criado');
          setValor('');
          setPremio('');
        },
        onError: (causa) => setErro(isApiError(causa) ? causa.message : 'Não foi possível salvar.'),
      },
    );
  };

  return (
    <MotionRoot>
      <section className="glass flex flex-col gap-4 rounded-xl p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-title text-fg">Meta do evento</h2>
          <div className="flex items-center gap-3">
            <span className="text-label text-fg-muted">
              {meta.nextMilestone
                ? `Faltam ${brlShort(meta.nextMilestone.remainingCents)} para ${meta.nextMilestone.prize}`
                : marcos.length > 0
                  ? 'Todos os marcos atingidos'
                  : 'Nenhum marco cadastrado'}
            </span>
            <IconButton
              size="sm"
              variant="ghost"
              label={aberto ? 'Fechar os marcos da meta' : 'Editar os marcos da meta'}
              aria-expanded={aberto}
              aria-controls="marcos-da-meta"
              icon={<Settings2 />}
              onClick={() => setAberto((v) => !v)}
            />
          </div>
        </div>

        {marcos.length === 0 ? (
          <p className="text-body text-fg-muted">
            Sem marcos, a barra de energia do Início e do Telão fica vazia. Use a engrenagem para cadastrar o
            primeiro.
          </p>
        ) : (
          <EnergyBar
            paid={meta.paidCents}
            milestones={marcos.map((m) => ({
              value: m.amountCents,
              label: m.prize,
              reached: situacaoDoMarco(m, meta) === 'sucesso',
              valueLabel: brlShort(m.amountCents),
            }))}
          />
        )}

        <p className="text-label text-fg-muted">Pago na meta: {brl(meta.paidCents)}</p>

        {/*
          Acordeão: a altura é animada de 0 ao conteúdo com a curva assinatura do DS
          (entrada rápida, chegada longa), por isso o movimento parece orgânico e não mecânico.
          Com prefers-reduced-motion o MotionRoot já reduz tudo sozinho.
        */}
        <AnimatePresence initial={false}>
          {aberto ? (
            <m.div
              id="marcos-da-meta"
              key="marcos"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{
                height: { duration: 0.55, ease: [0.16, 1, 0.3, 1] },
                opacity: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
              }}
              className="overflow-hidden"
            >
              <div className="flex flex-col gap-4 border-t border-line pt-4">
                <form onSubmit={adicionar} className="grid items-end gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]" noValidate>
                  <Field label="Valor (R$)">
                    <Input
                      inputMode="decimal"
                      placeholder="0,00"
                      value={valor}
                      onChange={(e) => setValor(e.target.value)}
                    />
                  </Field>
                  <Field label="Prêmio" error={erro}>
                    <Input
                      value={premio}
                      maxLength={200}
                      placeholder="O que a equipe ganha"
                      onChange={(e) => setPremio(e.target.value)}
                    />
                  </Field>
                  <Button type="submit" variant="primary" loading={criar.isPending}>
                    Criar marco
                  </Button>
                </form>

                {marcos.length === 0 ? (
                  <p className="text-body text-fg-muted">Nenhum marco ainda.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {marcos.map((marco) => {
                      const situacao = situacaoDoMarco(marco, meta);
                      return (
                        <PilulaMarco
                          key={marco.id}
                          marco={marco}
                          situacao={situacao}
                          {...(situacao === 'sucesso'
                            ? {}
                            : {
                                onRemover: () => {
                                  remover.mutate(marco.id, {
                                    onSuccess: () => notify.success('Marco removido'),
                                    onError: (causa) =>
                                      notify.error(
                                        isApiError(causa) ? causa.message : 'Não foi possível remover.',
                                      ),
                                  });
                                },
                              })}
                        />
                      );
                    })}
                  </div>
                )}

                <p className="text-caption text-fg-subtle">
                  Verde: marco atingido. Vermelho: a janela da meta terminou sem atingir. Cinza: ainda em andamento.
                  Marco atingido não pode ser removido.
                </p>
              </div>
            </m.div>
          ) : null}
        </AnimatePresence>
      </section>
    </MotionRoot>
  );
}
