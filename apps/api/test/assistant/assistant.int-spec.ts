/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AssistantLlm,
  type AssistantLlmRequest,
  type AssistantLlmResult,
} from '../../src/modules/assistant/assistant-llm.js';
import {
  anonymous,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

describe('Atena (F17)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let seller: TestClient;
  let other: TestClient;
  const calls: AssistantLlmRequest[] = [];
  let next: AssistantLlmResult = { text: 'Resposta simulada', refused: false, inputTokens: 10, outputTokens: 5 };
  const BASE_FICTICIA = 'Regra de teste: o caixa fica no balcão fictício.';

  beforeAll(async () => {
    ctx = await createTestApp({ ANTHROPIC_API_KEY: 'chave-ficticia-de-teste', ATENA_MODEL: 'modelo-de-teste' });
    await createEvent(ctx);
    const llm = ctx.app.get(AssistantLlm);
    llm.complete = (request) => {
      calls.push(request);
      return Promise.resolve(next);
    };
    const login = async (role: 'ADMIN' | 'SELLER') => {
      const p = await createStaffUser(ctx, role);
      return loginAs(ctx, { identifier: p.user.email, password: p.password });
    };
    admin = await login('ADMIN');
    seller = await login('SELLER');
    other = await login('SELLER');
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('exige sessão; base só ADMIN', async () => {
    await anonymous(ctx).get('/atena').expect(401);
    expect((await seller.get('/atena/knowledge')).status).toBe(403);
    expect((await seller.put('/atena/knowledge').send({ content: 'x' })).status).toBe(403);
    expect((await admin.get('/atena/knowledge')).body).toMatchObject({ content: '', apiKeyConfigured: true, model: 'modelo-de-teste' });
  });

  it('sem base: indisponível (503 amigável) e o modelo nem é chamado', async () => {
    const state = await seller.get('/atena');
    expect(state.body).toMatchObject({ available: false, messages: [] });
    expect(state.body.unavailableMessage).toContain('indisponível');
    const response = await seller.post('/atena/messages').send({ question: 'Onde fica o caixa?' });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('ASSISTANT_UNAVAILABLE');
    expect(calls).toHaveLength(0);
  });

  it('com base: responde, monta o prompt com a base do banco e guarda o histórico só da pessoa', async () => {
    const saved = await admin.put('/atena/knowledge').send({ content: BASE_FICTICIA });
    expect(saved.status).toBe(200);
    expect(saved.body.characterCount).toBe(BASE_FICTICIA.length);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'assistant.knowledge_updated' } })).toBe(1);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'assistant.knowledge_updated' } });
    expect(JSON.stringify(audit.metadata)).not.toContain('balcão');

    const response = await seller.post('/atena/messages').send({ question: 'Onde fica o caixa?' });
    expect(response.status).toBe(200);
    expect(response.body.answer.content).toBe('Resposta simulada');
    const call = calls.at(-1) as AssistantLlmRequest;
    expect(call.model).toBe('modelo-de-teste');
    expect(call.context).toContain(BASE_FICTICIA);
    expect(call.messages.at(-1)?.content).toContain('DADOS AO VIVO');
    expect(call.messages.at(-1)?.content).toContain('Onde fica o caixa?');
    expect(call.instructions).toContain('Atena');

    // Segunda pergunta leva o histórico anterior; o histórico do outro vendedor continua vazio.
    await seller.post('/atena/messages').send({ question: 'E o horário do pitch?' }).expect(200);
    expect(calls.at(-1)?.messages).toHaveLength(3);
    expect(calls.at(-1)?.messages[0]).toEqual({ role: 'user', content: 'Onde fica o caixa?' });
    expect((await other.get('/atena')).body.messages).toHaveLength(0);
    const mine = await seller.get('/atena');
    expect(mine.body).toMatchObject({ available: true, unavailableMessage: null });
    expect(mine.body.messages.map((m: { role: string }) => m.role)).toEqual(['USER', 'ASSISTANT', 'USER', 'ASSISTANT']);

    await seller.delete('/atena/messages').expect(204);
    expect((await seller.get('/atena')).body.messages).toHaveLength(0);
  });

  it('recusa do modelo vira resposta padrão; falha do modelo vira 503 sem gravar a pergunta', async () => {
    next = { text: '', refused: true, inputTokens: null, outputTokens: null };
    const refused = await other.post('/atena/messages').send({ question: 'Pergunta qualquer' });
    expect(refused.status).toBe(200);
    expect(refused.body.answer.content).toContain('Não consigo responder');

    const { AssistantLlmError } = await import('../../src/modules/assistant/assistant-llm.js');
    ctx.app.get(AssistantLlm).complete = () => Promise.reject(new AssistantLlmError('status 500'));
    const before = await ctx.prisma.assistantMessage.count();
    expect((await other.post('/atena/messages').send({ question: 'Outra pergunta' })).status).toBe(503);
    expect(await ctx.prisma.assistantMessage.count()).toBe(before);
  });

  it('limite de taxa: 20 perguntas a cada 10 min por pessoa; pergunta inválida 422', async () => {
    ctx.app.get(AssistantLlm).complete = () => Promise.resolve(next);
    next = { text: 'ok', refused: false, inputTokens: 1, outputTokens: 1 };
    expect((await admin.post('/atena/messages').send({ question: ' ' })).status).toBe(422);
    let last = 200;
    for (let i = 0; i < 21; i += 1) {
      last = (await admin.post('/atena/messages').send({ question: `Pergunta ${String(i)}` })).status;
    }
    expect(last).toBe(429);
  });
});
