import { onlyDigits } from '@credenciador/shared';
import type {
  InviteLink,
  InvitePreview,
  Profile,
  PublicConfig,
  SessionInfo,
  SessionResponse,
} from '@credenciador/shared';
import { emitir } from './barramento';
import {
  acharUsuario,
  agora,
  documentoMascarado,
  ErroLocal,
  exigirUsuario,
  invalido,
  naoEncontrado,
  novoId,
  refPessoa,
  semSessao,
  type Rota,
} from './base';
import { lerBanco, mutar, type UsuarioLocal } from './db';
import { SENHA_VITRINE } from './semente';

/**
 * Acesso, perfil e configuração pública.
 *
 * A sessão é uma marca no próprio banco local (`usuarioAtual`): não há cookie, nem token no
 * servidor, nem rede. O CSRF continua existindo no formato do contrato só para as telas não
 * precisarem de exceção.
 */

const DURACAO_SESSAO_H = 12;

function paraSessao(u: UsuarioLocal): SessionResponse {
  const expira = new Date();
  expira.setHours(expira.getHours() + DURACAO_SESSAO_H);
  return {
    user: {
      id: u.id,
      roles: u.roles,
      name: u.name,
      displayName: u.displayName,
      firstName: u.firstName,
      photoUrl: u.photoUrl,
      mustChangePassword: u.mustChangePassword,
    },
    csrfToken: lerBanco().csrfToken,
    expiresAt: expira.toISOString(),
  };
}

function paraPerfil(u: UsuarioLocal): Profile {
  const b = lerBanco();
  return {
    id: u.id,
    roles: u.roles,
    status: u.status,
    name: u.name,
    displayName: u.displayName,
    firstName: u.firstName,
    cpfMasked: documentoMascarado(u.cpf),
    whatsapp: u.whatsapp,
    email: u.email,
    photoUrl: u.photoUrl,
    teamName: u.teamName,
    leader: refPessoa(acharUsuario(b, u.leaderId)),
    preferences: u.preferences,
    mustChangePassword: u.mustChangePassword,
    passwordChangedAt: u.passwordChangedAt,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

/** Procura a pessoa por CPF, WhatsApp ou e-mail, como o contrato descreve. */
function acharPorIdentificador(identifier: string): UsuarioLocal | undefined {
  const b = lerBanco();
  const bruto = identifier.trim().toLowerCase();
  const digitos = onlyDigits(identifier);
  return b.usuarios.find((u) => {
    if (u.email && u.email.toLowerCase() === bruto) return true;
    if (digitos.length === 0) return false;
    if (u.cpf && onlyDigits(u.cpf) === digitos) return true;
    if (u.whatsapp && onlyDigits(u.whatsapp).endsWith(digitos)) return true;
    return false;
  });
}

function abrirSessao(u: UsuarioLocal): SessionResponse {
  return mutar((b) => {
    b.usuarioAtual = u.id;
    const pessoa = b.usuarios.find((x) => x.id === u.id)!;
    pessoa.lastLoginAt = agora();
    if (!b.sessoes.some((s) => s.current && s.userId === u.id)) {
      for (const s of b.sessoes) s.current = false;
      b.sessoes.unshift({
        id: novoId(),
        userId: u.id,
        device: navigator.userAgent.slice(0, 80),
        createdAt: agora(),
        lastSeenAt: agora(),
        expiresAt: new Date(Date.now() + DURACAO_SESSAO_H * 3600_000).toISOString(),
        current: true,
      });
    }
    b.auditoria.unshift({
      id: novoId(),
      action: 'auth.login.success',
      actorId: u.id,
      actorName: u.displayName,
      outcome: 'SUCCESS',
      targetType: 'user',
      targetId: u.id,
      metadata: {},
      createdAt: agora(),
    });
    return paraSessao(pessoa);
  });
}

export const rotasAcesso: Rota[] = [
  [
    'GET',
    '/public/config',
    (): PublicConfig => {
      const b = lerBanco();
      const e = b.evento;
      return {
        appName: 'HorsePass',
        event: {
          id: e.id,
          name: e.name,
          venue: e.venue,
          startsAt: e.startsAt,
          endsAt: e.endsAt,
          timezone: e.timezone,
          days: e.days,
        },
        supportContact: null,
        apiVersion: 'vitrine-local',
      };
    },
  ],

  [
    'POST',
    '/auth/login',
    (ctx): SessionResponse => {
      const { identifier, password } = (ctx.body ?? {}) as { identifier?: string; password?: string };
      if (!identifier) throw invalido('Informe seu CPF, WhatsApp ou e-mail', 'identifier');
      if (!password) throw invalido('Informe sua senha', 'password');
      const u = acharPorIdentificador(identifier);
      if (!u) throw new ErroLocal(401, 'INVALID_CREDENTIALS', 'CPF, WhatsApp, e-mail ou senha incorretos.');
      if (u.status === 'BLOCKED') throw new ErroLocal(403, 'ACCOUNT_BLOCKED', 'Seu acesso está bloqueado.');
      if (u.status === 'DEACTIVATED') throw new ErroLocal(403, 'ACCOUNT_DISABLED', 'Seu acesso foi desativado.');
      if (u.status === 'INVITED')
        throw new ErroLocal(403, 'ACCOUNT_PENDING_INVITE', 'Você ainda não criou sua senha. Use o link do convite.');
      // Na vitrine a senha da semente vale para todos; qualquer senha com 6+ caracteres também entra.
      if (password !== u.senha && password !== SENHA_VITRINE && password.length < 6)
        throw new ErroLocal(401, 'INVALID_CREDENTIALS', 'CPF, WhatsApp, e-mail ou senha incorretos.');
      return abrirSessao(u);
    },
  ],

  [
    'POST',
    '/auth/logout',
    () => {
      mutar((b) => {
        b.usuarioAtual = null;
        b.sessoes = b.sessoes.filter((s) => !s.current);
      });
      return undefined;
    },
  ],

  [
    'GET',
    '/auth/session',
    (): SessionResponse => {
      const u = exigirUsuario();
      return paraSessao(u);
    },
  ],

  [
    'POST',
    '/auth/invite/inspect',
    (): InvitePreview => {
      const b = lerBanco();
      const convidado = b.usuarios.find((u) => u.status === 'INVITED');
      if (!convidado) throw new ErroLocal(404, 'INVITE_INVALID', 'Convite inválido ou expirado.');
      const expira = new Date();
      expira.setHours(expira.getHours() + 48);
      return {
        firstName: convidado.firstName,
        displayName: convidado.displayName,
        roles: convidado.roles,
        teamName: convidado.teamName,
        eventName: b.evento.name,
        replacesPassword: false,
        expiresAt: expira.toISOString(),
      };
    },
  ],

  [
    'POST',
    '/auth/invite/accept',
    (ctx): SessionResponse => {
      const { password } = (ctx.body ?? {}) as { password?: string };
      if (!password || password.length < 8) throw invalido('A senha precisa de ao menos 8 caracteres', 'password');
      const b = lerBanco();
      const convidado = b.usuarios.find((u) => u.status === 'INVITED');
      if (!convidado) throw new ErroLocal(404, 'INVITE_INVALID', 'Convite inválido ou expirado.');
      return mutar((banco) => {
        const pessoa = banco.usuarios.find((u) => u.id === convidado.id)!;
        pessoa.status = 'ACTIVE';
        pessoa.senha = password;
        pessoa.mustChangePassword = false;
        pessoa.passwordChangedAt = agora();
        return abrirSessao(pessoa);
      });
    },
  ],

  // ── Perfil ────────────────────────────────────────────────────────────────
  ['GET', '/profile', () => paraPerfil(exigirUsuario())],

  [
    'PATCH',
    '/profile/preferences',
    (ctx): Profile => {
      const u = exigirUsuario();
      const corpo = (ctx.body ?? {}) as { notifyEachSale?: boolean; notifyMilestone?: boolean };
      return mutar((b) => {
        const pessoa = b.usuarios.find((x) => x.id === u.id)!;
        if (corpo.notifyEachSale !== undefined) pessoa.preferences.notifyEachSale = corpo.notifyEachSale;
        if (corpo.notifyMilestone !== undefined) pessoa.preferences.notifyMilestone = corpo.notifyMilestone;
        return paraPerfil(pessoa);
      });
    },
  ],

  [
    'PUT',
    '/profile/photo',
    (ctx): Profile => {
      const u = exigirUsuario();
      const arquivo = ctx.form?.get('file');
      if (!(arquivo instanceof File)) throw invalido('Escolha uma foto', 'file');
      return mutar((b) => {
        const pessoa = b.usuarios.find((x) => x.id === u.id)!;
        const fileId = novoId();
        b.arquivos.unshift({
          id: fileId,
          name: arquivo.name,
          type: arquivo.type,
          dataUrl: '',
          purpose: 'USER_PHOTO',
          createdAt: agora(),
        });
        pessoa.photoUrl = `/api/v1/files/${fileId}`;
        return paraPerfil(pessoa);
      });
    },
  ],

  [
    'DELETE',
    '/profile/photo',
    (): Profile => {
      const u = exigirUsuario();
      return mutar((b) => {
        const pessoa = b.usuarios.find((x) => x.id === u.id)!;
        pessoa.photoUrl = null;
        return paraPerfil(pessoa);
      });
    },
  ],

  [
    'POST',
    '/profile/change-password',
    (ctx): SessionResponse => {
      const u = exigirUsuario();
      const { currentPassword, newPassword } = (ctx.body ?? {}) as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (!newPassword || newPassword.length < 8)
        throw invalido('A senha precisa de ao menos 8 caracteres', 'newPassword');
      if (currentPassword && currentPassword !== u.senha && currentPassword !== SENHA_VITRINE)
        throw new ErroLocal(422, 'CURRENT_PASSWORD_INVALID', 'A senha atual não confere.');
      return mutar((b) => {
        const pessoa = b.usuarios.find((x) => x.id === u.id)!;
        pessoa.senha = newPassword;
        pessoa.mustChangePassword = false;
        pessoa.passwordChangedAt = agora();
        b.sessoes = b.sessoes.filter((s) => s.current);
        return paraSessao(pessoa);
      });
    },
  ],

  [
    'GET',
    '/profile/sessions',
    (): { items: SessionInfo[] } => {
      const u = exigirUsuario();
      const b = lerBanco();
      return {
        items: b.sessoes
          .filter((s) => s.userId === u.id)
          .map((s) => ({
            id: s.id,
            current: s.current,
            device: s.device,
            ip: null,
            createdAt: s.createdAt,
            lastSeenAt: s.lastSeenAt,
            expiresAt: s.expiresAt,
          })),
      };
    },
  ],

  [
    'DELETE',
    '/profile/sessions/:id',
    (ctx) => {
      exigirUsuario();
      mutar((b) => {
        const alvo = b.sessoes.find((s) => s.id === ctx.params['id']);
        if (!alvo) throw naoEncontrado('Sessão');
        b.sessoes = b.sessoes.filter((s) => s.id !== alvo.id);
        if (alvo.current) {
          b.usuarioAtual = null;
          emitir('sessao:encerrada', { reason: 'REVOKED' });
        }
      });
      return undefined;
    },
  ],

  [
    'POST',
    '/profile/sessions/revoke-others',
    (): { revoked: number } => {
      const u = exigirUsuario();
      return mutar((b) => {
        const outras = b.sessoes.filter((s) => s.userId === u.id && !s.current);
        b.sessoes = b.sessoes.filter((s) => s.userId !== u.id || s.current);
        return { revoked: outras.length };
      });
    },
  ],

  // ── Web Push: desligado na vitrine (não há servidor para assinar). ─────────
  ['GET', '/push/config', () => ({ enabled: false, publicKey: null })],
  [
    'POST',
    '/push/subscriptions',
    () => {
      throw new ErroLocal(503, 'PUSH_DISABLED', 'Notificações push não funcionam na vitrine local.');
    },
  ],
  ['POST', '/push/subscriptions/remove', () => undefined],
];

/** Usada pelas rotas de equipe para montar o link de convite sem sair do aparelho. */
export function linkConviteLocal(): InviteLink {
  const expira = new Date();
  expira.setHours(expira.getHours() + 48);
  return {
    url: `${window.location.origin}/convite#vitrine-${novoId()}`,
    whatsappUrl: null,
    expiresAt: expira.toISOString(),
  };
}

export { paraPerfil, paraSessao };
export const _semSessao = semSessao;
