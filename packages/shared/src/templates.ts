/**
 * Modelos de WhatsApp (doc 09 do Mirante): variáveis entre chaves, ex.: "Oi, {primeiro_nome}!".
 * A API resolve as variáveis (dados do participante, do pedido e do evento) e devolve a prévia pronta;
 * esta função é a mesma dos dois lados para a prévia ao editar um modelo.
 */
export const TEMPLATE_VARIABLES = [
  'primeiro_nome',
  'vendedor',
  'evento',
  'produto',
  'condicao',
  'valor',
  'validade',
  'vagas',
  'link_formulario',
  'local_caixa',
  'numero_pedido',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateVariables = Partial<Record<TemplateVariable, string>>;

export const TEMPLATE_VARIABLE_LABELS: Record<TemplateVariable, string> = {
  primeiro_nome: 'Primeiro nome do cliente',
  vendedor: 'Nome de exibição de quem envia',
  evento: 'Nome do evento',
  produto: 'Produto do pedido',
  condicao: 'Condição (à vista ou parcelado, com valor)',
  valor: 'Valor total do pedido',
  validade: 'Validade da condição',
  vagas: 'Vagas restantes do produto',
  link_formulario: 'Link do formulário de fechamento',
  local_caixa: 'Local do caixa',
  numero_pedido: 'Número do pedido',
};

const VARIABLE_PATTERN = /\{([a-z_]+)\}/g;

/** Substitui as variáveis conhecidas; variável sem valor fica como está (a tela avisa que falta dado). */
export function renderTemplate(body: string, variables: TemplateVariables): string {
  return body.replace(VARIABLE_PATTERN, (match, name: string) => {
    const value = variables[name as TemplateVariable];
    return value === undefined || value === '' ? match : value;
  });
}

/** Variáveis usadas no texto que ainda ficaram sem valor depois da renderização. */
export function missingTemplateVariables(rendered: string): string[] {
  return [...rendered.matchAll(VARIABLE_PATTERN)].map((match) => match[1] as string);
}

/** Variáveis desconhecidas (erro de digitação do admin ao editar o modelo). */
export function unknownTemplateVariables(body: string): string[] {
  return [...body.matchAll(VARIABLE_PATTERN)]
    .map((match) => match[1] as string)
    .filter((name) => !(TEMPLATE_VARIABLES as readonly string[]).includes(name));
}
