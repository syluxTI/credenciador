import { ErroLocal, type Contexto, type Metodo, type Rota } from './base';
import { rotasAcesso } from './rotas-acesso';
import { rotasAdmin } from './rotas-admin';
import { rotasEvento } from './rotas-evento';
import { rotasPessoas } from './rotas-pessoas';
import { rotasPorta } from './rotas-porta';
import { rotasVendas } from './rotas-vendas';
import './semente';

/**
 * Backend local do HorsePass.
 *
 * Substitui a API, o Postgres e o Docker por um atendedor em memória respaldado pelo
 * localStorage. `lib/api.ts` chama `atenderLocal` no lugar do `fetch`; nenhuma requisição
 * sai do aparelho.
 */

export { ErroLocal } from './base';
export { criarFonteLocal, emitir } from './barramento';
export { lerBanco, ouvirBanco, reiniciarBanco, CHAVE_BANCO } from './db';
export { SENHA_VITRINE } from './semente';

const ROTAS: Rota[] = [
  ...rotasAcesso,
  ...rotasEvento,
  ...rotasPessoas,
  ...rotasVendas,
  ...rotasPorta,
  ...rotasAdmin,
];

interface RotaCompilada {
  metodo: Metodo;
  segmentos: string[];
  manipulador: Rota[2];
  /** Rotas sem parâmetro vencem as com parâmetro no mesmo comprimento. */
  fixos: number;
}

const COMPILADAS: RotaCompilada[] = ROTAS.map(([metodo, padrao, manipulador]) => {
  const segmentos = padrao.split('/').filter((s) => s !== '');
  return {
    metodo,
    segmentos,
    manipulador,
    fixos: segmentos.filter((s) => !s.startsWith(':')).length,
  };
}).sort((a, b) => b.fixos - a.fixos);

function casar(rota: RotaCompilada, partes: string[]): Record<string, string> | null {
  if (rota.segmentos.length !== partes.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < partes.length; i += 1) {
    const esperado = rota.segmentos[i]!;
    if (esperado.startsWith(':')) {
      params[esperado.slice(1)] = decodeURIComponent(partes[i]!);
      continue;
    }
    if (esperado !== partes[i]) return null;
  }
  return params;
}

export interface PedidoLocalEntrada {
  path: string;
  method: Metodo;
  query?: Record<string, string>;
  body?: unknown;
  form?: FormData | null;
}

/** Resultado de uma chamada atendida localmente. */
export interface RespostaLocal {
  status: number;
  data: unknown;
}

/**
 * Atende uma chamada que antes ia para `/api/v1`. Lança ErroLocal quando a rota responde erro,
 * e um ErroLocal 404 quando o caminho não existe no atendedor.
 */
export function atenderLocal(entrada: PedidoLocalEntrada): RespostaLocal {
  const limpo = entrada.path.split('?')[0]!;
  const partes = limpo.split('/').filter((s) => s !== '');

  for (const rota of COMPILADAS) {
    if (rota.metodo !== entrada.method) continue;
    const params = casar(rota, partes);
    if (!params) continue;
    const ctx: Contexto = {
      params,
      query: entrada.query ?? {},
      body: entrada.body,
      form: entrada.form ?? null,
    };
    const data = rota.manipulador(ctx);
    const status = data === undefined ? 204 : entrada.method === 'POST' ? 201 : 200;
    return { status, data };
  }

  throw new ErroLocal(404, 'NOT_FOUND', `Esta ação não existe na vitrine local (${entrada.method} ${limpo}).`);
}

/** Lista os caminhos atendidos (usada pelos testes e pela tela de ajustes). */
export function rotasAtendidas(): string[] {
  return ROTAS.map(([metodo, padrao]) => `${metodo} ${padrao}`).sort();
}
