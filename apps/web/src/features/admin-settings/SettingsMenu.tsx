import {
  Banknote,
  CalendarDays,
  Cpu,
  FileUp,
  Flag,
  Megaphone,
  MessageSquareText,
  Monitor,
  Package,
  Printer,
  ScanLine,
  Send,
  ScrollText,
  Settings,
  Settings2,
  Ticket,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { cn, ListRow, Sheet } from '@/design-system';
import { useSession } from '@/features/auth/session';
import { DOOR_PATHS } from '@/features/door/use-door-paths';
import { EventResetSection } from './EventResetSection';
import { WhatsappConnectionSection } from './WhatsappConnectionSection';
import { usePrintStations } from '@/features/door/label/use-print-stations';

interface SettingsLink {
  to: string;
  title: string;
  description: string;
  icon: ReactNode;
}

/** Tudo o que o admin configura, por assunto (só links para as telas que já existem; o menu não tem rota). */
const SECTIONS: { title: string; links: SettingsLink[] }[] = [
  {
    title: 'Impressão de etiquetas',
    links: [
      {
        to: DOOR_PATHS.printHost,
        title: 'Computador de impressão (host)',
        description: 'Ligar este computador como host, dar o nome e baixar o atalho do Windows',
        icon: <Monitor />,
      },
      { to: '/painel/etiquetas', title: 'Etiquetas em lote', description: 'Imprimir os crachás de uma categoria', icon: <Printer /> },
    ],
  },
  {
    title: 'Equipe e acesso',
    links: [
      { to: '/painel/equipe', title: 'Usuários da equipe', description: 'Perfis, convites, bloqueio e times', icon: <UserCog /> },
      { to: '/painel/equipe/nova', title: 'Cadastrar pessoa', description: 'Nova pessoa da equipe com convite', icon: <UserPlus /> },
      { to: '/painel/equipe', title: 'Enviar acessos da equipe', description: 'Convites de primeiro acesso pelo WhatsApp', icon: <Send /> },
      { to: '/painel/auditoria', title: 'Auditoria', description: 'Quem fez o quê e quando', icon: <ScrollText /> },
    ],
  },
  {
    title: 'Evento e vendas',
    links: [
      { to: '/painel/evento', title: 'Evento', description: 'Datas, horários e dados do evento', icon: <Settings2 /> },
      { to: '/painel/cardapio', title: 'Cardápio', description: 'Produtos e condições de preço', icon: <Package /> },
      { to: '/painel/meta', title: 'Meta e prêmios', description: 'Marcos da meta coletiva', icon: <Flag /> },
      { to: '/painel/cronograma', title: 'Cronograma', description: 'Programação dos dias', icon: <CalendarDays /> },
      { to: '/painel/financeiro', title: 'Financeiro', description: 'Pagamentos e conferência', icon: <Banknote /> },
    ],
  },
  {
    title: 'Comunicação',
    links: [
      { to: '/painel/comunicados', title: 'Comunicados', description: 'Avisos para a equipe', icon: <Megaphone /> },
      { to: '/painel/mensagens', title: 'Mensagens', description: 'Modelos de WhatsApp', icon: <MessageSquareText /> },
      { to: '/painel/atena', title: 'Atena', description: 'Base de conhecimento da assistente', icon: <Cpu /> },
    ],
  },
  {
    title: 'Participantes e credenciamento',
    links: [
      { to: '/painel/participantes', title: 'Participantes', description: 'Clientes e dados de contato', icon: <Users /> },
      { to: '/painel/ingressos', title: 'Ingressos', description: 'QR Code, reemissão e revogação', icon: <Ticket /> },
      { to: '/painel/importacoes', title: 'Importações', description: 'Planilhas de participantes', icon: <FileUp /> },
      { to: '/painel/credenciamentos', title: 'Credenciamentos', description: 'Entradas registradas na porta', icon: <ScanLine /> },
    ],
  },
];

/** Computadores host ligados agora (o que os celulares veem em "Imprimir em"). */
function OnlineHosts({ enabled }: { enabled: boolean }) {
  const stations = usePrintStations(enabled);
  const items = stations.data?.items ?? [];
  return (
    <div className="grid gap-1 rounded-2xl border border-line bg-surface p-3" data-testid="settings-hosts">
      <p className="text-label font-semibold text-fg-muted">Computadores de impressão ligados agora</p>
      {stations.isPending ? (
        <p className="text-body text-fg-muted">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="text-body text-fg-muted">Nenhum computador de impressão ligado agora.</p>
      ) : (
        <ul className="grid gap-1">
          {items.map((station) => (
            <li key={station.id} className="text-body text-fg">
              <b>{station.name}</b> <span className="text-fg-muted">· {station.userName}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Folha de configurações do admin (sem rota própria: abre por cima da tela atual). */
export function SettingsSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { pathname } = useLocation();
  // Tocou num link: fecha a folha quando a tela muda.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    onOpenChange(false);
  }, [pathname, onOpenChange]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Configurações" description="Tudo o que o admin configura no Mirante.">
      <div className="grid gap-5" data-testid="settings-sheet">
        {SECTIONS.map((section) => (
          <section key={section.title} className="grid gap-1" aria-label={section.title}>
            <h3 className="text-label font-semibold uppercase tracking-wide text-fg-muted">{section.title}</h3>
            {section.title === 'Impressão de etiquetas' ? <OnlineHosts enabled={open} /> : null}
            <div className="grid">
              {section.links.map((link) => (
                <ListRow key={`${link.to}|${link.title}`} to={link.to} icon={link.icon} title={link.title} description={link.description} />
              ))}
            </div>
          </section>
        ))}
        <WhatsappConnectionSection enabled={open} />
        <EventResetSection enabled={open} />
      </div>
    </Sheet>
  );
}

/**
 * Botão "Configurações" (engrenagem): só para o ADMIN. `kind` adapta ao lugar: ícone no topo do Início, item do menu
 * do painel no celular ou linha do menu lateral no computador.
 */
export function SettingsButton({ kind = 'icon' }: { kind?: 'icon' | 'chip' | 'sidebar' }) {
  const { roles } = useSession();
  const [open, setOpen] = useState(false);
  if (!roles.includes('ADMIN')) return null;
  const button =
    kind === 'icon' ? (
      <button
        type="button"
        aria-label="Configurações"
        onClick={() => setOpen(true)}
        className="grid size-12 shrink-0 place-items-center rounded-2xl border border-line bg-surface text-fg [&_svg]:size-[22px]"
      >
        <Settings aria-hidden="true" />
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'flex min-h-11 items-center gap-2 text-label [&_svg]:size-4',
          kind === 'chip'
            ? 'shrink-0 rounded-full border border-line px-4 font-bold text-fg'
            : 'w-full rounded-md px-3 text-fg hover:bg-[color-mix(in_srgb,transparent,var(--fg)_5%)]',
        )}
      >
        <Settings aria-hidden="true" />
        Configurações
      </button>
    );
  return (
    <>
      {button}
      <SettingsSheet open={open} onOpenChange={setOpen} />
    </>
  );
}
