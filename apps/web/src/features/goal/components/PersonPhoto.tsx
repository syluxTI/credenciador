import { initials } from '@credenciador/shared';
import { useState } from 'react';
import { avatarColor, cn } from '@/design-system';

const SIZES = { sm: 'size-8 text-caption', md: 'size-11 text-label', lg: 'size-[60px] text-title' } as const;

/**
 * Foto da pessoa (GET /files/:id, mesma origem, com a sessão) ou, sem foto ou se ela falhar, as iniciais sobre uma
 * cor de sub-marca. O Avatar do design system só faz as iniciais; o ranking e o telão pedem a foto.
 */
export function PersonPhoto({
  name,
  photoUrl,
  size = 'md',
  className,
}: {
  name: string;
  photoUrl: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const color = avatarColor(name);
  return (
    <span
      role="img"
      aria-label={name}
      className={cn('inline-grid shrink-0 select-none place-items-center overflow-hidden rounded-full font-bold', SIZES[size], className)}
      style={{ backgroundColor: color.bg, color: color.fg }}
    >
      {photoUrl && !failed ? (
        <img src={photoUrl} alt="" className="size-full object-cover" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  );
}
