import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { EnergyBar } from './EnergyBar';
import { HourBars } from './HourBars';
import { HorsePassBottomBar } from './HorsePassBottomBar';
import { RankingRow } from './RankingRow';
import { StatusPill } from './StatusPill';
import { TicketSeal } from './TicketSeal';
import { HORSEPASS_ICONS } from './icons';
import { buildEnergySegments } from '@credenciador/shared';
import { avatarColor } from '../data/Avatar';

describe('buildEnergySegments (shared)', () => {
  it('acende round-down de pago/último marco * 40 e marca a ponta no seguinte', () => {
    const segs = buildEnergySegments(35, [45, 60, 75, 100]);
    expect(segs).toHaveLength(40);
    expect(segs.filter((s) => s.filled)).toHaveLength(14);
    expect(segs[14]!.tip).toBe(true);
    expect(segs.filter((s) => s.tip)).toHaveLength(1);
    expect(segs.filter((s) => s.milestone).map((s) => s.index)).toEqual([17, 23, 29, 39]);
    expect(segs[3]!.delaySeconds).toBe(0.18);
  });

  it('meta batida enche tudo e não há ponta', () => {
    const segs = buildEnergySegments(120, [45, 60, 75, 100]);
    expect(segs.every((s) => s.filled)).toBe(true);
    expect(segs.some((s) => s.tip)).toBe(false);
  });
});

describe('EnergyBar', () => {
  it('renderiza 40 segmentos, ponta, marcos mais altos e rótulos', () => {
    const { container } = render(
      <EnergyBar
        paid={20}
        milestones={[
          { value: 40, label: 'Marco A' },
          { value: 80, label: 'Marco B', reached: false },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Meta em 25 por cento' })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-segment]')).toHaveLength(40);
    expect(container.querySelectorAll('[data-segment="cheio"]')).toHaveLength(10);
    expect(container.querySelectorAll('[data-segment="ponta"]')).toHaveLength(1);
    const marco = container.querySelector<HTMLElement>('[data-segment="marco"]')!;
    expect(marco.style.height).toBe('34px');
    expect(container.querySelector<HTMLElement>('[data-segment="vazio"]')!.style.height).toBe('22px');
    expect(screen.getByText('Marco A')).toBeInTheDocument();
    expect(screen.getByText('Marco B')).toBeInTheDocument();
  });

  it('cada valor e prêmio fica embaixo do segmento do seu marco (pontas encostam na borda)', () => {
    const milestones = [
      { value: 360_000_000, label: 'Spa day' },
      { value: 480_000_000, label: '+ 1 salário' },
      { value: 600_000_000, label: '+ ½ salário' },
      { value: 800_000_000, label: '+ ½ salário' },
    ];
    const { container } = render(<EnergyBar paid={0} milestones={milestones} />);
    const tall = [...container.querySelectorAll('[data-segment]')]
      .map((el, i) => ((el as HTMLElement).style.height === '34px' ? i : -1))
      .filter((i) => i >= 0);
    const labels = [...container.querySelectorAll<HTMLElement>('[data-segment-index]')];
    expect(labels.map((el) => Number(el.dataset['segmentIndex']))).toEqual(tall); // 17, 23, 29, 39
    expect(labels.map((el) => el.style.gridColumn)).toEqual(tall.map((i) => `${i + 1} / span 1`));
    expect(labels[0]?.style.justifySelf).toBe('center');
    expect(labels[3]?.style.justifySelf).toBe('end');
  });

  it('tamanho tv usa segmentos de 60 e 90 px', () => {
    const { container } = render(<EnergyBar paid={0} size="tv" milestones={[{ value: 100, label: 'M' }]} />);
    expect(container.querySelector<HTMLElement>('[data-segment="marco"]')!.style.height).toBe('90px');
    expect(container.querySelector<HTMLElement>('[data-segment="ponta"]')!.style.height).toBe('60px');
  });
});

describe('RankingRow', () => {
  it('pódio na escada de opacidade (100%, 62%, 30%); demais só número', () => {
    const { container } = render(
      <div>
        {[1, 2, 3, 4].map((p) => (
          <RankingRow key={p} position={p} name={`Pessoa ${p}`} value="R$ 1" />
        ))}
      </div>,
    );
    const medals = [...container.querySelectorAll<HTMLElement>('span.rounded-full.size-7')];
    expect(medals[0]!.style.backgroundColor).toBe('var(--fg)');
    expect(medals[1]!.style.backgroundColor).toBe('var(--t62)');
    expect(medals[2]!.style.backgroundColor).toBe('var(--t30)');
    expect(medals[3]!.dataset.medal).toBeUndefined();
    expect(screen.getByText('4º')).toBeInTheDocument();
  });

  it('destaca a linha do próprio usuário', () => {
    const { container } = render(<RankingRow position={4} name="Mariana C." value="R$ 138.000" highlight />);
    expect(container.firstElementChild).toHaveAttribute('data-highlight', 'true');
  });
});

describe('HourBars', () => {
  it('acende só a barra da hora atual', () => {
    const { container } = render(<HourBars values={[1, 4, 2]} labels={['10h', '11h', '12h']} currentIndex={1} />);
    expect(container.querySelectorAll('[data-bar="atual"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-bar="normal"]')).toHaveLength(2);
    const atual = container.querySelector<HTMLElement>('[data-bar="atual"]')!;
    expect(atual.style.backgroundColor).toBe('var(--fg)');
    expect(atual.style.height).toBe('120px');
    expect(container.querySelector('[data-label="atual"]')).toHaveTextContent('11h');
  });
});

describe('HorsePassBottomBar', () => {
  it('divide os itens em volta da coruja central e marca o ativo', () => {
    render(
      <MemoryRouter initialEntries={['/vendas']}>
        <HorsePassBottomBar
          items={[
            { to: '/', label: 'Início', icon: <i />, end: true },
            { to: '/clientes', label: 'Clientes', icon: <i /> },
            { to: '/vendas', label: 'Vendas', icon: <i /> },
            { to: '/ranking', label: 'Ranking', icon: <i /> },
          ]}
          center={{ to: '/atena', label: 'b.ia' }}
        />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/', '/clientes', '/atena', '/vendas', '/ranking']);
    expect(screen.getByRole('link', { name: 'b.ia' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vendas' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('horsepass-bottom-bar-center').className).toContain('-mt-[30px]');
  });

  it('funciona sem coruja, com itens configuráveis', () => {
    render(
      <MemoryRouter>
        <HorsePassBottomBar items={[{ to: '/a', label: 'A', icon: <i /> }, { to: '/b', label: 'B', icon: <i /> }]} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.queryByTestId('horsepass-bottom-bar-center')).toBeNull();
  });
});

describe('TicketSeal e StatusPill', () => {
  it('VIP é ouro com texto escuro; Gold e Silver usam fundos suaves', () => {
    render(
      <>
        <TicketSeal tier="VIP" />
        <TicketSeal category="Ingresso Gold 2026" />
        <TicketSeal tier="SILVER" />
      </>,
    );
    const vip = screen.getByText('VIP');
    expect(vip.style.backgroundColor).toBe('var(--fg)');
    expect(vip.style.color).toBe('var(--canvas)');
    expect(screen.getByText('Gold').style.border).toBe('1px solid var(--fg)');
    expect(screen.getByText('Silver').style.backgroundColor).toBe('var(--surface-muted)');
  });

  it('pílula de status com ponto colorido por tom', () => {
    const { container } = render(
      <>
        <StatusPill tone="ok">Pago</StatusPill>
        <StatusPill tone="wait">Aguardando</StatusPill>
        <StatusPill tone="cash">Pago no caixa</StatusPill>
      </>,
    );
    const dots = [...container.querySelectorAll<HTMLElement>('[data-dot]')].map((d) => d.style.backgroundColor);
    expect(dots).toEqual(['var(--ok)', 'var(--wa)', 'var(--fg)']);
  });
});

describe('ícones e avatar', () => {
  it('ícones têm traço 1,8, 24x24 e currentColor', () => {
    expect(Object.keys(HORSEPASS_ICONS)).toHaveLength(20);
    const Icon = HORSEPASS_ICONS.home;
    const { container } = render(<Icon />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('stroke-width')).toBe('1.8');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('cor do avatar é estável por nome', () => {
    expect(avatarColor('Lucas T.')).toEqual(avatarColor('Lucas T.'));
  });
});
