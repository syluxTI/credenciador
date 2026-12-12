import { IconLock } from '@/design-system';

/** Aviso do preço fixo, com "Pedir" (pedido de desconto à aprovação). */
export function PriceLockNote({ onRequest, disabled }: { onRequest?: (() => void) | undefined; disabled?: boolean | undefined }) {
  return (
    <div className="flex items-center gap-2.5 px-1 text-caption text-fg-muted">
      <IconLock size={18} className="shrink-0" />
      <span className="grow">Preço do cardápio oficial. Desconto só com aprovação.</span>
      {onRequest ? (
        <button type="button" onClick={onRequest} disabled={disabled} className="font-bold text-fg underline disabled:opacity-50">
          Pedir
        </button>
      ) : null}
    </div>
  );
}
