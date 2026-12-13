import { ROLE_LABELS, type Profile, type SessionInfo } from '@credenciador/shared';
import { Download, LogOut, Monitor, ShieldCheck, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  InlineAlert,
  KeyValue,
  ListRow,
  Modal,
  notify,
  PageHeader,
  SegmentedControl,
  Skeleton,
  Switch,
} from '@/design-system';
import { useLogout } from '@/features/auth/session';
import { usePushSubscription, type PushStatus } from '@/features/pwa/use-push-subscription';
import { PhotoPicker } from '@/features/shared/PhotoPicker';
import { isApiError } from '@/lib/api';
import { formatDateTime, formatRelative, formatWhatsapp } from '@/lib/format';
import { useTheme, type ThemePreference } from '@/lib/theme';
import { ChangePasswordForm } from '../ChangePasswordForm';
import {
  useProfile,
  useRemovePhoto,
  useRevokeOtherSessions,
  useRevokeSession,
  useSessions,
  useUpdatePreferences,
  useUploadPhoto,
} from '../queries';

/** Perfil: dados, foto, preferências de aviso, tema, senha, sessões e sair. Mesma tela para todos os perfis. */
export default function ProfilePage() {
  const profile = useProfile();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title="Meu perfil" description="Seus dados, avisos e segurança." />
      {profile.isPending ? (
        <div className="flex flex-col gap-4" role="status" aria-label="Carregando perfil">
          <Skeleton className="h-40" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : profile.isError ? (
        <ErrorState description="Não foi possível carregar seu perfil." onRetry={() => void profile.refetch()} />
      ) : (
        <>
          <DataSection profile={profile.data} />
          <NoticesSection profile={profile.data} />
          <AppearanceSection />
          <SecuritySection />
          <SessionsSection />
          <AboutSection />
        </>
      )}
    </div>
  );
}

// ── Dados e foto ────────────────────────────────────────────────────────────
function DataSection({ profile }: { profile: Profile }) {
  const upload = useUploadPhoto();
  const remove = useRemovePhoto();
  const [confirmRemove, setConfirmRemove] = useState(false);
  return (
    <Card padding="lg">
      <CardHeader className="flex-row items-center gap-4">
        <PhotoPicker
          imageUrl={profile.photoUrl}
          label="Trocar foto de perfil"
          size={72}
          onSelect={async (file) => {
            try {
              await upload.mutateAsync(file);
              notify.success('Foto atualizada');
            } catch (error) {
              notify.error('Não foi possível enviar a foto', isApiError(error) ? error.message : undefined);
            }
          }}
          disabled={upload.isPending}
        >
          <div className="min-w-0 flex-1">
            <CardTitle>{profile.name}</CardTitle>
            <CardDescription className="mt-1 flex flex-wrap gap-1.5">
              {profile.roles.map((role) => (
                <Badge key={role} tone="brand">
                  {ROLE_LABELS[role]}
                </Badge>
              ))}
            </CardDescription>
          </div>
        </PhotoPicker>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {profile.photoUrl ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)} loading={remove.isPending}>
              Remover foto
            </Button>
          ) : (
            <p className="text-caption text-fg-subtle">Toque no círculo para adicionar sua foto.</p>
          )}
        </div>
        <KeyValue
          columns={2}
          items={[
            { label: 'Nome', value: profile.name },
            { label: 'CPF', value: profile.cpfMasked ?? 'Não informado' },
            { label: 'WhatsApp', value: formatWhatsapp(profile.whatsapp) },
            { label: 'E-mail', value: profile.email ?? 'Não informado' },
            ...(profile.teamName ? [{ label: 'Time', value: profile.teamName }] : []),
            ...(profile.leader ? [{ label: 'Líder', value: profile.leader.displayName }] : []),
            { label: 'Último acesso', value: profile.lastLoginAt ? formatDateTime(profile.lastLoginAt) : 'Agora' },
            {
              label: 'Senha alterada em',
              value: profile.passwordChangedAt ? formatDateTime(profile.passwordChangedAt) : 'Nunca',
            },
          ]}
        />
        <p className="text-caption text-fg-subtle">
          Nome, CPF, WhatsApp, perfis e time são alterados só pelo admin do evento.
        </p>
      </CardContent>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Remover a foto?"
        description="Seu ranking e o telão voltam a mostrar as iniciais do seu nome."
        confirmLabel="Remover foto"
        tone="danger"
        loading={remove.isPending}
        onConfirm={async () => {
          try {
            await remove.mutateAsync();
            notify.success('Foto removida');
          } catch (error) {
            notify.error('Não foi possível remover a foto', isApiError(error) ? error.message : undefined);
          }
        }}
      />
    </Card>
  );
}

// ── Avisos ──────────────────────────────────────────────────────────────────
const PUSH_HINT: Partial<Record<PushStatus, string>> = {
  unsupported:
    'Este navegador não recebe avisos fora do app. No iPhone, adicione o HorsePass à tela de início (iOS 16.4 ou mais novo).',
  unavailable: 'Os avisos no celular não estão disponíveis neste momento.',
  blocked: 'As notificações estão bloqueadas neste aparelho. Libere nos ajustes do navegador ou do aparelho.',
};

function NoticesSection({ profile }: { profile: Profile }) {
  const update = useUpdatePreferences();
  const push = usePushSubscription();
  const change = (body: { notifyEachSale: boolean } | { notifyMilestone: boolean }) =>
    update.mutate(body, {
      onError: (error) => notify.error('Não foi possível salvar', isApiError(error) ? error.message : undefined),
    });
  const pushHint = PUSH_HINT[push.status];

  return (
    <Card padding="lg">
      <CardHeader>
        <CardTitle>Avisos</CardTitle>
        <CardDescription>Escolha o que chega como notificação. Comunicados do admin sempre chegam.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <Switch
          label="Avisar a cada venda paga"
          checked={profile.preferences.notifyEachSale}
          disabled={update.isPending}
          onCheckedChange={(checked) => change({ notifyEachSale: checked })}
        />
        <Switch
          label="Avisar quando a meta bater um marco"
          checked={profile.preferences.notifyMilestone}
          disabled={update.isPending}
          onCheckedChange={(checked) => change({ notifyMilestone: checked })}
        />
        <Switch
          label="Receber avisos neste aparelho"
          checked={push.status === 'on'}
          disabled={push.busy || push.status === 'loading' || push.status === 'unsupported' || push.status === 'unavailable' || push.status === 'blocked'}
          onCheckedChange={(checked) => void (checked ? push.enable() : push.disable())}
        />
        {pushHint ? <p className="text-caption text-fg-subtle">{pushHint}</p> : null}
        {push.error ? (
          <InlineAlert tone="danger" className="mt-2">
            {push.error}
          </InlineAlert>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ── Aparência ───────────────────────────────────────────────────────────────
function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  return (
    <Card padding="lg">
      <CardHeader>
        <CardTitle>Aparência</CardTitle>
        <CardDescription>"Sistema" segue o tema do aparelho; sem preferência, o escuro.</CardDescription>
      </CardHeader>
      <CardContent>
        <SegmentedControl<ThemePreference>
          aria-label="Tema"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'system', label: 'Sistema' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Escuro' },
          ]}
        />
      </CardContent>
    </Card>
  );
}

// ── Segurança ───────────────────────────────────────────────────────────────
function SecuritySection() {
  const [open, setOpen] = useState(false);
  return (
    <Card padding="lg">
      <CardHeader>
        <CardTitle>Senha</CardTitle>
        <CardDescription>Ao trocar a senha, os outros aparelhos conectados são desconectados.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="secondary" size="lg" onClick={() => setOpen(true)}>
          <ShieldCheck aria-hidden="true" className="size-4" /> Alterar senha
        </Button>
      </CardContent>
      <Modal open={open} onOpenChange={setOpen} title="Alterar senha">
        <ChangePasswordForm
          onChanged={() => {
            notify.success('Senha alterada', 'Os outros aparelhos foram desconectados.');
            setOpen(false);
          }}
        />
      </Modal>
    </Card>
  );
}

// ── Sessões ─────────────────────────────────────────────────────────────────
function SessionsSection() {
  const sessions = useSessions();
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();
  const [target, setTarget] = useState<SessionInfo | null>(null);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const items = sessions.data?.items ?? [];
  const others = items.filter((item) => !item.current);

  return (
    <Card padding="lg">
      <CardHeader>
        <CardTitle>Sessões ativas</CardTitle>
        <CardDescription>Aparelhos conectados à sua conta. Encerre os que você não reconhece.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {sessions.isPending ? (
          <div role="status" aria-label="Carregando sessões" className="flex flex-col gap-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : sessions.isError ? (
          <ErrorState description="Não foi possível carregar as sessões." onRetry={() => void sessions.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title="Nenhuma sessão ativa" description="Isso não deveria acontecer: atualize a página." />
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li key={item.id}>
                <ListRow
                  icon={/Android|iOS|iPhone/.test(item.device) ? <Smartphone aria-hidden="true" /> : <Monitor aria-hidden="true" />}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {item.device}
                      {item.current ? <Badge tone="success">Este aparelho</Badge> : null}
                    </span>
                  }
                  description={`Último uso ${formatRelative(item.lastSeenAt)}${item.ip ? ` · IP ${item.ip}` : ''}`}
                  trailing={
                    item.current ? null : (
                      <Button variant="ghost" size="sm" onClick={() => setTarget(item)}>
                        Encerrar
                      </Button>
                    )
                  }
                />
              </li>
            ))}
          </ul>
        )}
        {others.length > 0 ? (
          <Button variant="secondary" size="md" className="self-start" onClick={() => setConfirmOthers(true)}>
            Encerrar todas as outras sessões
          </Button>
        ) : null}
      </CardContent>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Encerrar esta sessão?"
        description={`O aparelho "${target?.device ?? ''}" será desconectado e precisará entrar de novo.`}
        confirmLabel="Encerrar sessão"
        tone="danger"
        loading={revoke.isPending}
        onConfirm={async () => {
          if (!target) return;
          try {
            await revoke.mutateAsync(target.id);
            notify.success('Sessão encerrada');
          } catch (error) {
            notify.error('Não foi possível encerrar', isApiError(error) ? error.message : undefined);
          }
        }}
      />
      <ConfirmDialog
        open={confirmOthers}
        onOpenChange={setConfirmOthers}
        title="Encerrar as outras sessões?"
        description="Todos os aparelhos, exceto este, serão desconectados."
        confirmLabel="Encerrar outras"
        tone="danger"
        loading={revokeOthers.isPending}
        onConfirm={async () => {
          try {
            const result = await revokeOthers.mutateAsync();
            notify.success(result.revoked === 1 ? '1 sessão encerrada' : `${result.revoked} sessões encerradas`);
          } catch (error) {
            notify.error('Não foi possível encerrar', isApiError(error) ? error.message : undefined);
          }
        }}
      />
    </Card>
  );
}

// ── Aplicativo e sair ───────────────────────────────────────────────────────
function AboutSection() {
  const logout = useLogout();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  return (
    <Card padding="lg">
      <CardContent className="flex flex-col gap-2">
        <ListRow
          to="/instalar"
          icon={<Download aria-hidden="true" />}
          title="Instalar aplicativo"
          description="Abra mais rápido e receba os avisos no celular."
          chevron
        />
        <Button variant="danger" size="lg" className="mt-2 self-start" onClick={() => setConfirm(true)}>
          <LogOut aria-hidden="true" className="size-4" /> Sair
        </Button>
      </CardContent>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Sair da conta?"
        description="Você precisará entrar novamente para acessar o HorsePass neste aparelho."
        confirmLabel="Sair"
        tone="danger"
        loading={logout.isPending}
        onConfirm={async () => {
          await logout.mutateAsync().catch(() => undefined);
          void navigate('/entrar', { replace: true });
        }}
      />
    </Card>
  );
}
