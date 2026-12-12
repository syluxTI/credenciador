import { Avatar } from '@/design-system';
import { cn } from '@/design-system';

/** Foto da pessoa (`/api/v1/files/:id`) ou, sem foto, as iniciais sobre cor de sub-marca. */
export function UserAvatar({
  name,
  photoUrl,
  size = 56,
  className,
}: {
  name: string;
  photoUrl: string | null | undefined;
  /** Lado em px (só para foto; sem foto usa o tamanho "lg" do design system). */
  size?: number;
  className?: string;
}) {
  if (!photoUrl) return <Avatar name={name} size="lg" className={className} />;
  return (
    <img
      src={photoUrl}
      alt={name}
      width={size}
      height={size}
      className={cn('shrink-0 rounded-full object-cover', className)}
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}
