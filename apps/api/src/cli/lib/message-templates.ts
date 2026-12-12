import type { TemplateSuggestion } from '@credenciador/shared';

/** Modelos de WhatsApp iniciais (doc 09 do Mirante, seção 1). Editáveis pelo admin; "Proposta" e "Escassez" ficam travados. */
export interface DefaultTemplate {
  name: string;
  suggestion: TemplateSuggestion;
  isLocked: boolean;
  body: string;
}

export const DEFAULT_MESSAGE_TEMPLATES: readonly DefaultTemplate[] = [
  {
    name: 'Apresentação',
    suggestion: 'NO_ORDER',
    isLocked: false,
    body: 'Oi, {primeiro_nome}! Aqui é {vendedor}, da equipe BRL, aqui no {evento}. Que bom ter você com a gente. Qualquer dúvida sobre as formações e condições do evento, fala comigo por aqui.',
  },
  {
    name: 'Proposta',
    suggestion: 'ORDER_OPEN',
    isLocked: true,
    body: '{primeiro_nome}, conforme conversamos, segue sua condição para o {produto}: {condicao}. Essa condição vale até {validade}.',
  },
  {
    name: 'Link do formulário',
    suggestion: 'ORDER_CLOSED',
    isLocked: false,
    body: '{primeiro_nome}, parabéns pela decisão! Para eu preparar seu contrato, preencha seus dados neste link, leva 2 minutos: {link_formulario}',
  },
  {
    name: 'Lembrete do formulário',
    suggestion: 'FORM_REMINDER',
    isLocked: false,
    body: '{primeiro_nome}, ainda faltam seus dados para o contrato do {produto}: {link_formulario}. Qualquer dificuldade, me chama.',
  },
  {
    name: 'Lembrete do caixa',
    suggestion: 'FORM_FILLED',
    isLocked: false,
    body: '{primeiro_nome}, seu pedido do {produto} já está pronto no caixa ({local_caixa}). É só finalizar o pagamento informando o pedido {numero_pedido}.',
  },
  {
    name: 'Escassez',
    suggestion: 'SCARCITY',
    isLocked: true,
    body: '{primeiro_nome}, aviso rápido: a condição do {produto} encerra às {validade} e restam {vagas} vagas.',
  },
  {
    name: 'Pagamento confirmado',
    suggestion: 'PAID',
    isLocked: false,
    body: '{primeiro_nome}, pagamento confirmado! Seja bem-vindo(a) ao {produto}. Seu contrato chega no seu e-mail para assinatura.',
  },
  {
    name: 'Retomada pós-evento',
    suggestion: 'POST_EVENT',
    isLocked: false,
    body: '{primeiro_nome}, obrigado por estar com a gente no {evento}. Se fizer sentido conversar com calma sobre o {produto}, estou por aqui.',
  },
];
