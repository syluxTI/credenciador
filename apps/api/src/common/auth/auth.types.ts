import type { Role, UserStatus } from '@credenciador/shared';

/** Pessoa autenticada da requisição (carregada pelo SessionGuard). Nunca inclui hash de senha. */
export interface AuthUser {
  id: string;
  /** Vários perfis por pessoa: a autorização é "qualquer um destes". */
  roles: Role[];
  name: string;
  /** "Mariana C." (tag, ranking, telão). */
  displayName: string;
  status: UserStatus;
  mustChangePassword: boolean;
  /** Líder do time (null = sem líder). */
  leaderId: string | null;
}

export interface AuthSession {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  idleExpiresAt: Date;
}

export interface AuthContext {
  user: AuthUser;
  session: AuthSession;
}

declare module 'express-serve-static-core' {
  interface Request {
    /** Preenchido pelo SessionGuard em rotas não públicas. */
    auth?: AuthContext;
  }
}
