import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../utils/cn';

export interface ListRowProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  onClick?: () => void;
  to?: string;
  className?: string;
}

const ROW =
  'flex min-h-[3.75rem] w-full items-center gap-3 border-b border-line bg-transparent px-1 py-3 text-left ' +
  'transition-[background-color,transform] duration-(--duration-fast) ease-standard';
const INTERACTIVE = 'hover:bg-[color-mix(in_srgb,transparent,var(--fg)_5%)] active:scale-[.99]';

/** Linha tocável de lista (altura mínima 60px): ícone, título, descrição, elemento à direita e seta. */
export function ListRow({
  icon,
  title,
  description,
  trailing,
  chevron,
  onClick,
  to,
  className,
}: ListRowProps) {
  const interactive = Boolean(onClick ?? to);
  const content = (
    <>
      {icon ? (
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-fg [&_svg]:size-5 [&_svg]:stroke-[1.75]"
        >
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-title text-fg">{title}</span>
        {description ? <span className="line-clamp-2 block text-body text-fg-muted [overflow-wrap:anywhere]">{description}</span> : null}
      </span>
      {trailing ? <span className="shrink-0 text-body text-fg-muted">{trailing}</span> : null}
      {(chevron ?? interactive) ? (
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-fg"
        >
          <ChevronRight className="size-4 stroke-2" />
        </span>
      ) : null}
    </>
  );
  const classes = cn(ROW, interactive && INTERACTIVE, className);
  if (to) {
    return (
      <Link to={to} className={classes}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {content}
      </button>
    );
  }
  return <div className={classes}>{content}</div>;
}
