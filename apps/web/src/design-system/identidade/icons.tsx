/* eslint-disable react-refresh/only-export-components -- exporta também helpers/constantes puros (sem impacto no HMR do design system) */
import type { ReactNode, SVGProps } from 'react';

/** Ícones do HorsePass (doc 06): traço 1,8, 24 x 24, extremidades arredondadas, cor herdada (currentColor). Nunca emoji. */
export interface HorsePassIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  /** Rótulo acessível; sem ele o ícone é decorativo (aria-hidden). */
  title?: string;
  size?: number;
}

function make(name: string, children: ReactNode) {
  function HorsePassSvg({ title, size = 24, ...rest }: HorsePassIconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        role={title ? 'img' : undefined}
        aria-label={title}
        aria-hidden={title ? undefined : true}
        focusable="false"
        data-icon={name}
        {...rest}
      >
        {children}
      </svg>
    );
  }
  HorsePassSvg.displayName = `Icon${name}`;
  return HorsePassSvg;
}

export const IconHome = make('home', <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />);
export const IconClients = make(
  'clients',
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" />
    <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.5 3.5 5.2" />
  </>,
);
export const IconSales = make('sales', <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />);
export const IconRanking = make(
  'ranking',
  <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5a2.5 2.5 0 0 0 3.5 3.5M16 6h3.5a2.5 2.5 0 0 1-3.5 3.5M12 13v4M8 21h8M9 17h6" />,
);
export const IconQr = make(
  'qr',
  <>
    <rect x="3" y="3" width="7" height="7" />
    <rect x="14" y="3" width="7" height="7" />
    <rect x="3" y="14" width="7" height="7" />
    <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
  </>,
);
export const IconSearch = make(
  'search',
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </>,
);
export const IconBell = make('bell', <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />);
export const IconCamera = make(
  'camera',
  <>
    <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
    <circle cx="12" cy="13.5" r="3.5" />
  </>,
);
export const IconChat = make('chat', <path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z" />);
export const IconBack = make('back', <path d="M15 5l-7 7 7 7" />);
export const IconForward = make('forward', <path d="M9 5l7 7-7 7" />);
export const IconPlus = make('plus', <path d="M12 5v14M5 12h14" />);
export const IconMinus = make('minus', <path d="M5 12h14" />);
export const IconEdit = make('edit', <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />);
export const IconLock = make(
  'lock',
  <>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </>,
);
export const IconCheck = make('check', <path d="M5 12.5l4.5 4.5L19 7.5" />);
export const IconSend = make('send', <path d="M4 12l16-8-6 16-2.5-6.5z" />);
export const IconMenu = make('menu', <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7M8 11h7" />);
export const IconCalendar = make(
  'calendar',
  <>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </>,
);
export const IconWifiOff = make(
  'wifi-off',
  <path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5v.01" />,
);

export const HORSEPASS_ICONS = {
  home: IconHome,
  clients: IconClients,
  sales: IconSales,
  ranking: IconRanking,
  qr: IconQr,
  search: IconSearch,
  bell: IconBell,
  camera: IconCamera,
  chat: IconChat,
  back: IconBack,
  forward: IconForward,
  plus: IconPlus,
  minus: IconMinus,
  edit: IconEdit,
  lock: IconLock,
  check: IconCheck,
  send: IconSend,
  menu: IconMenu,
  calendar: IconCalendar,
  'wifi-off': IconWifiOff,
} as const;

export type HorsePassIconName = keyof typeof HORSEPASS_ICONS;

/** Ícone por nome (útil para menus configuráveis por perfil). */
export function HorsePassIcon({ name, ...rest }: HorsePassIconProps & { name: HorsePassIconName }) {
  const Icon = HORSEPASS_ICONS[name];
  return <Icon {...rest} />;
}
