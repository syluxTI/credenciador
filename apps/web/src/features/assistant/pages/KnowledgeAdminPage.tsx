import { ASSISTANT_KNOWLEDGE_MAX, type AssistantKnowledge } from '@credenciador/shared';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  InlineAlert,
  notify,
  PageHeader,
  Skeleton,
  Textarea,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useKnowledge, useSaveKnowledge } from '../api';

function Editor({ knowledge }: { knowledge: AssistantKnowledge }) {
  const [content, setContent] = useState(knowledge.content);
  const save = useSaveKnowledge();
  const dirty = content !== knowledge.content;
  const tooLong = content.length > ASSISTANT_KNOWLEDGE_MAX;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Integração</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Badge tone={knowledge.apiKeyConfigured ? 'success' : 'danger'}>
            {knowledge.apiKeyConfigured ? 'Chave configurada' : 'Chave não configurada'}
          </Badge>
          <Badge>Modelo {knowledge.model}</Badge>
          <Badge tone={knowledge.content.trim() ? 'success' : 'warning'}>
            {knowledge.content.trim() ? 'Base cadastrada' : 'Base vazia'}
          </Badge>
          {!knowledge.apiKeyConfigured || !knowledge.content.trim() ? (
            <p className="w-full text-caption text-fg-subtle">
              Sem chave ou sem base, a equipe vê "Atena indisponível".
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Base de conhecimento</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <InlineAlert tone="info">
            A Atena responde só com este texto, o cardápio e o cronograma. Marque o que ainda não está definido com
            [A CONFIRMAR]. O conteúdo fica apenas no banco de dados.
          </InlineAlert>
          <Textarea
            aria-label="Base de conhecimento"
            rows={18}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="font-mono text-body"
          />
          <p className={tooLong ? 'text-caption text-danger-text' : 'text-caption text-fg-subtle'}>
            {formatNumber(content.length)} de {formatNumber(ASSISTANT_KNOWLEDGE_MAX)} caracteres
            {knowledge.updatedAt
              ? ` · salvo em ${formatDateTime(knowledge.updatedAt)}${knowledge.updatedBy ? ` por ${knowledge.updatedBy.displayName}` : ''}`
              : ''}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={!dirty} onClick={() => setContent(knowledge.content)}>
              Descartar alterações
            </Button>
            <Button
              variant="primary"
              loading={save.isPending}
              disabled={!dirty || tooLong}
              onClick={() =>
                save.mutate(content, {
                  onSuccess: () => notify.success('Base da Atena salva'),
                  onError: (e) => notify.error('Não foi possível salvar', isApiError(e) ? e.message : undefined),
                })
              }
            >
              Salvar base
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function KnowledgeAdminPage() {
  const query = useKnowledge();
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Atena" description="Base de conhecimento usada nas respostas da assistente." />
      {query.isPending ? (
        <Skeleton className="h-72 w-full" aria-label="Carregando a base" />
      ) : query.isError ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : (
        <Editor key={query.data.updatedAt ?? 'novo'} knowledge={query.data} />
      )}
    </div>
  );
}
