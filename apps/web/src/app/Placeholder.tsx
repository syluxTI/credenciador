import { Hammer } from 'lucide-react';
import { EmptyState } from '@/design-system';

/** Tela ainda não implementada: cada agente de funcionalidade substitui o arquivo da página. */
export function Placeholder({ name }: { name: string }) {
  return <EmptyState icon={<Hammer />} title="Em construção" description={name} />;
}
