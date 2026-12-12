import { noticeListResponseSchema, type NoticeItem } from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '@/features/auth/session';
import { Button, Modal } from '@/design-system';
import { apiFetch } from '@/lib/api';
import { useSseEvent } from '@/lib/use-sse';
import { useMarkRead } from './api';
import { noticeTime } from './notice-time';

const MAX_MISSED = 5;

/**
 * Comunicados em pop-up (um de cada vez, em fila). Chegam por SSE `aviso:novo` (tipo comunicado) e, ao abrir o app
 * ou reconectar, pelos ainda não lidos. "Entendi" marca como lido. Avisos de outros tipos ficam só no sino.
 * `seen` impede repetir o mesmo comunicado (StrictMode, reconexão, consulta refeita).
 */
export function AnnouncementPopups() {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [queue, setQueue] = useState<NoticeItem[]>([]);
  const seen = useRef(new Set<string>());
  const markRead = useMarkRead();

  useEffect(() => {
    // Outra pessoa no mesmo aparelho: recomeça.
    seen.current = new Set();
    setQueue([]);
  }, [userId]);

  const enqueue = useCallback((items: NoticeItem[]) => {
    const fresh = items.filter((item) => !seen.current.has(item.id));
    if (fresh.length === 0) return;
    fresh.forEach((item) => seen.current.add(item.id));
    setQueue((current) => [...current, ...fresh]);
  }, []);

  useSseEvent('aviso:novo', ({ notice }) => {
    if (userId && notice.kind === 'ANNOUNCEMENT' && !notice.read) enqueue([notice]);
  });

  // Não lidos recebidos enquanto o app estava fechado (refeita ao reconectar, pois o SSE invalida 'notices').
  const missed = useQuery({
    queryKey: ['notices', 'popup'],
    queryFn: ({ signal }) =>
      apiFetch('/notices', {
        query: { page: 1, pageSize: 20, kind: 'ANNOUNCEMENT' },
        schema: noticeListResponseSchema,
        signal,
      }),
    enabled: userId !== null,
  });
  useEffect(() => {
    if (!missed.data) return;
    const unread = missed.data.items.filter((item) => item.kind === 'ANNOUNCEMENT' && !item.read).slice(0, MAX_MISSED);
    // Mais antigo primeiro, para ler na ordem em que foram enviados.
    enqueue([...unread].reverse());
  }, [missed.data, enqueue]);

  const current = queue[0] ?? null;
  const dismiss = useCallback(() => {
    if (!current) return;
    markRead.mutate({ ids: [current.id] });
    setQueue((items) => items.slice(1));
  }, [current, markRead]);

  if (!current) return null;
  const author = current.title ?? current.author?.displayName ?? 'Mirante';
  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
      title="Comunicado"
      description={`${author} · ${noticeTime(current.sentAt)}`}
      footer={
        <Button variant="brand" onClick={dismiss} className="w-full">
          Entendi
        </Button>
      }
    >
      <p className="whitespace-pre-wrap break-words text-body text-fg">{current.body}</p>
      {queue.length > 1 ? (
        <p className="mt-3 text-label text-fg-muted">Mais {queue.length - 1} na fila.</p>
      ) : null}
    </Modal>
  );
}
