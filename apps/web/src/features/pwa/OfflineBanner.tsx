import { WifiOff } from 'lucide-react';
import { useOnline } from '@/lib/use-online';
import './use-install-prompt'; // registra o convite de instalação cedo (o evento pode disparar logo)

/** Faixa global quando o aparelho está sem internet: vendas, check-in e meta dependem de conexão. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-(--z-toast) flex items-center justify-center gap-2 bg-warning-soft px-4 pb-2 pt-[max(0.5rem,var(--safe-top))] text-label text-warning-text"
    >
      <WifiOff className="size-4" aria-hidden="true" />
      Sem conexão. Alguns dados podem estar desatualizados.
    </div>
  );
}
