import {
  CircleCheck,
  Clock,
  CircleX,
  Download,
  FileSpreadsheet,
  Home,
  Plus,
  QrCode,
  ScanLine,
  Settings,
  Ticket,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  AppShell,
  Avatar,
  Badge,
  BottomNav,
  EnergyBar,
  ExperienceLoader,
  HeroValue,
  HourBars,
  LivePulse,
  MilestoneList,
  HorsePassBottomBar,
  HORSEPASS_ICONS,
  OwlTile,
  Range,
  Wordmark,
  Glifo,
  RankingRow,
  StatusPill,
  TicketSeal,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DocumentInput,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Fab,
  Field,
  FileDropzone,
  FilterBar,
  IconButton,
  InlineAlert,
  Input,
  KeyValue,
  ListRow,
  LoadingScreen,
  Modal,
  OtpInput,
  PageHeader,
  Pagination,
  PasswordInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ProgressRing,
  SearchField,
  SegmentedControl,
  Select,
  Sheet,
  Sidebar,
  Skeleton,
  Spinner,
  StatCard,
  StatusBadge,
  Stepper,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
  Toaster,
  Tooltip,
} from '../index';

type Theme = 'system' | 'light' | 'dark';

interface DemoRow {
  id: string;
  name: string;
  document: string;
  status: string;
}

const DEMO_ROWS: DemoRow[] = [
  { id: '1', name: 'Maria da Silva', document: '123.***.***-09', status: 'PENDING' },
  { id: '2', name: 'João Pereira', document: '987.***.***-00', status: 'VALIDATED' },
  { id: '3', name: 'Ana Souza', document: '456.***.***-11', status: 'REVOKED' },
];

/** QR de exemplo (32 caracteres após o prefixo): somente para a vitrine. */
const SAMPLE_QR = 'CRD1:' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-4 text-h2 text-fg">{title}</h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

function ResultField({
  tone,
  icon,
  label,
  detail,
}: {
  tone: 'valid' | 'used' | 'invalid';
  icon: ReactNode;
  label: string;
  detail: string;
}) {
  const style = { background: `var(--result-${tone}-bg)`, color: `var(--result-${tone}-fg)` };
  return (
    <div
      role="status"
      style={style}
      className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-2xl p-6 text-center shadow-md"
    >
      <span aria-hidden="true" className="[&_svg]:size-14 [&_svg]:stroke-[1.75]">
        {icon}
      </span>
      <p className="display text-display">{label}</p>
      <p className="text-body-lg opacity-90">{detail}</p>
    </div>
  );
}

function Demo() {
  const [theme, setTheme] = useState<Theme>('dark');
  const [text, setText] = useState('');
  const [password, setPassword] = useState('');
  const [document, setDocument] = useState('');
  const [otp, setOtp] = useState('');
  const [search, setSearch] = useState('');
  const [select, setSelect] = useState<string | undefined>(undefined);
  const [check, setCheck] = useState(true);
  const [toggle, setToggle] = useState(false);
  const [segment, setSegment] = useState<'a' | 'b' | 'c'>('a');
  const [sheet, setSheet] = useState(false);
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [loadingTable, setLoadingTable] = useState(false);
  const [page, setPage] = useState(1);
  const [file, setFile] = useState<string | null>(null);

  useEffect(() => {
    const root = window.document.documentElement;
    const previous = root.getAttribute('data-theme');
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    return () => {
      if (previous) root.setAttribute('data-theme', previous);
      else root.removeAttribute('data-theme');
    };
  }, [theme]);

  const nav = [
    { to: '/dev/design-system', label: 'Início', icon: <Home />, end: true },
    { to: '/dev/design-system#clientes', label: 'Clientes', icon: <Users /> },
    { to: '/dev/design-system#importar', label: 'Importar', icon: <FileSpreadsheet /> },
    { to: '/dev/design-system#perfil', label: 'Perfil', icon: <User /> },
  ];

  return (
    <AppShell
      maxWidth="md"
      sidebar={
        <Sidebar
          header={<p className="text-title text-fg">HorsePass</p>}
          groups={[{ label: 'Menu', items: nav }]}
          footer={<p className="text-caption text-fg-muted">Vitrine do design system</p>}
        />
      }
      bottomNav={
        <BottomNav
          items={nav}
          fab={{ to: '/dev/design-system#validar', label: 'Validar', icon: <ScanLine /> }}
        />
      }
    >
      <PageHeader
        title="Design system HorsePass"
        description="Todos os componentes, estados e os dois temas."
        actions={
          <div className="w-64 max-w-full">
            <SegmentedControl<Theme>
              aria-label="Tema"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'system', label: 'Sistema' },
                { value: 'light', label: 'Claro' },
                { value: 'dark', label: 'Escuro' },
              ]}
            />
          </div>
        }
      />

      <Section title="HorsePass: meta e energia">
        <HeroValue eyebrow="Meta global" value="R$ 280 mil" suffix="pagos de R$ 400 mil" caption="Exemplo de valor herói, solto no fundo." />
        <EnergyBar
          paid={280_000}
          milestones={[
            { value: 100_000, label: 'Marco 1' },
            { value: 200_000, label: 'Marco 2' },
            { value: 300_000, label: 'Marco 3' },
            { value: 400_000, label: 'Marco 4' },
          ]}
        />
        <MilestoneList
          milestones={[
            { value: 100_000, label: 'Marco atingido', reached: true, valueLabel: '100 mil' },
            { value: 200_000, label: 'Próximo marco', reached: false, valueLabel: '200 mil' },
          ]}
        />
        <HourBars values={[3, 6, 9, 14, 8, 5]} labels={['10h', '11h', '12h', '13h', '14h', '15h']} currentIndex={3} />
      </Section>

      <Section title="HorsePass: ranking, selos e avatares">
        <div>
          <RankingRow position={1} name="Lucas T." detail="6 produtos" value="R$ 27.000" />
          <RankingRow position={2} name="Pedro L." detail="4 produtos" value="R$ 18.000" />
          <RankingRow position={3} name="Ana B." detail="5 produtos" value="R$ 17.000" />
          <RankingRow position={4} name="Mariana C." detail="você · 3 produtos" value="R$ 13.000" highlight />
          <RankingRow position={5} name="Diego S." detail="3 produtos" value="R$ 12.000" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TicketSeal tier="VIP" />
          <TicketSeal tier="GOLD" />
          <TicketSeal tier="SILVER" />
          <StatusPill tone="ok">Pago</StatusPill>
          <StatusPill tone="wait">Aguardando</StatusPill>
          <StatusPill tone="cash">Pago no caixa</StatusPill>
          <LivePulse label="Agora" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {['Lucas T.', 'Pedro L.', 'Ana B.', 'Mariana C.', 'Diego S.', 'Bia N.'].map((n) => (
            <Avatar key={n} name={n} />
          ))}
        </div>
        <Tabs defaultValue="a">
          <TabsList variant="underline">
            <TabsTrigger value="a">Hoje</TabsTrigger>
            <TabsTrigger value="b">Semana</TabsTrigger>
          </TabsList>
        </Tabs>
      </Section>

      <Section title="HorsePass: marca, assistente e carregamento">
        <div className="flex flex-wrap items-center gap-8">
          <Wordmark height={17} />
          <Wordmark height={24} />
          <Wordmark height={20} glyphOnly />
          <Glifo size={34} className="text-fg" />
        </div>
        <div className="flex flex-wrap items-end gap-6">
          <OwlTile size="bar" />
          <OwlTile size="md" bordered />
          <ExperienceLoader />
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <Range min={0} max={30} step={0.5} defaultValue={9} valueLabel="9%" aria-label="Exemplo de faixa" className="max-w-sm" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary">Começar agora</Button>
          <Button variant="glass">Ver a malha</Button>
          <Button variant="secondary">Abrir console</Button>
        </div>
        <div className="flex flex-wrap gap-4 text-fg">
          {Object.entries(HORSEPASS_ICONS).map(([name, Icon]) => (
            <span key={name} title={name}>
              <Icon />
            </span>
          ))}
        </div>
        <div className="relative h-32 overflow-hidden rounded-xl border border-line">
          <HorsePassBottomBar
            className="!absolute"
            items={[
              { to: '/dev/design-system', label: 'Início', icon: <HORSEPASS_ICONS.home />, end: true },
              { to: '/dev/design-system/clientes', label: 'Clientes', icon: <HORSEPASS_ICONS.clients /> },
              { to: '/dev/design-system/vendas', label: 'Vendas', icon: <HORSEPASS_ICONS.sales /> },
              { to: '/dev/design-system/ranking', label: 'Ranking', icon: <HORSEPASS_ICONS.ranking /> },
            ]}
            center={{ to: '/dev/design-system/atena', label: 'b.ia' }}
          />
        </div>
      </Section>

      <Section title="Resultado da validação">
        <ResultField tone="valid" icon={<CircleCheck />} label="VÁLIDO" detail="Maria da Silva · Pista" />
        <ResultField
          tone="used"
          icon={<Clock />}
          label="JÁ UTILIZADO"
          detail="Validado às 19:42 por Carlos"
        />
        <ResultField tone="invalid" icon={<CircleX />} label="INVÁLIDO" detail="Ingresso não autorizado" />
      </Section>

      <Section title="Ingresso com QR">
        <Card variant="highlight" padding="lg">
          <CardHeader>
            <CardTitle>BRL Experience 2026</CardTitle>
            <CardDescription>Maria da Silva · Pista</CardDescription>
          </CardHeader>
          <div className="mx-auto w-fit rounded-xl bg-(--qr-paper) p-4">
            <QRCodeSVG
              value={SAMPLE_QR}
              size={200}
              marginSize={4}
              fgColor="#000000"
              bgColor="#ffffff"
              level="M"
              title="QR Code do ingresso"
            />
          </div>
          <p className="mt-3 text-center font-mono text-label tabular-nums">AB12-CD34</p>
        </Card>
      </Section>

      <Section title="Botões">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary">Primary</Button>
          <Button variant="brand">Brand</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="dashed">+ Nova venda</Button>
          <Button variant="danger" leftIcon={<Trash2 className="size-4" />}>
            Danger
          </Button>
          <Button variant="success">Success</Button>
          <Button disabled>Desabilitado</Button>
          <Button loading>Carregando</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm">sm</Button>
          <Button size="md">md</Button>
          <Button size="lg">lg</Button>
        </div>
        <Button variant="primary" size="xl" fullWidth leftIcon={<ScanLine className="size-6" />}>
          VALIDAR INGRESSO
        </Button>
        <div className="flex items-center gap-3">
          <IconButton label="Configurações" icon={<Settings />} />
          <IconButton label="Baixar" icon={<Download />} variant="secondary" />
          <IconButton label="Adicionar" icon={<Plus />} variant="ghost" />
          <Fab label="Validar" icon={<ScanLine />} />
        </div>
      </Section>

      <Section title="Formulário">
        <Card>
          <div className="flex flex-col gap-4">
            <Field label="Nome" hint="Como aparece no ingresso" required>
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Maria da Silva" />
            </Field>
            <Field label="E-mail" error="Informe um e-mail válido">
              <Input defaultValue="maria@" type="email" />
            </Field>
            <Field label="Senha" required>
              <PasswordInput showStrength value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label="CPF ou CNPJ">
              <DocumentInput value={document} onChange={setDocument} />
            </Field>
            <Field label="Código de verificação">
              <OtpInput value={otp} onChange={setOtp} />
            </Field>
            <Field label="Observações">
              <Textarea placeholder="Opcional" />
            </Field>
            <Field label="Tipo de ingresso">
              <Select
                value={select}
                onValueChange={setSelect}
                placeholder="Selecione"
                options={[
                  { value: 'pista', label: 'Pista' },
                  { value: 'vip', label: 'VIP' },
                  { value: 'camarote', label: 'Camarote' },
                ]}
              />
            </Field>
            <SearchField value={search} onChange={setSearch} placeholder="Buscar cliente" />
            <Checkbox checked={check} onCheckedChange={setCheck} label="Receber avisos por e-mail" />
            <Switch checked={toggle} onCheckedChange={setToggle} label="Modo de contingência" />
            <SegmentedControl<'a' | 'b' | 'c'>
              aria-label="Período"
              value={segment}
              onChange={setSegment}
              options={[
                { value: 'a', label: 'Hoje' },
                { value: 'b', label: '7 dias' },
                { value: 'c', label: 'Tudo' },
              ]}
            />
            <FileDropzone
              accept=".xlsx,.csv"
              maxSizeBytes={10 * 1024 * 1024}
              onFile={(f) => setFile(f.name)}
            />
            {file ? (
              <InlineAlert tone="success" title="Arquivo recebido">
                {file}
              </InlineAlert>
            ) : null}
          </div>
        </Card>
      </Section>

      <Section title="Dados">
        <div className="grid grid-cols-2 gap-3">
          <StatCard
            label="Validados"
            value="1.248"
            hint="82% do esperado"
            icon={<CircleCheck />}
            tone="success"
          />
          <StatCard label="Pendentes" value="271" icon={<Ticket />} tone="brand" />
          <StatCard label="Carregando" value="0" loading />
          <StatCard label="Recusados" value="12" icon={<CircleX />} tone="danger" />
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusBadge kind="ticket" status="PENDING" />
          <StatusBadge kind="ticket" status="VALIDATED" />
          <StatusBadge kind="ticket" status="REVOKED" />
          <StatusBadge kind="validation" status="DUPLICATE" />
          <StatusBadge kind="user" status="active" />
          <StatusBadge kind="user" status="inactive" />
          <StatusBadge kind="import" status="PROCESSING" />
          <StatusBadge kind="import" status="COMPLETED" />
          <StatusBadge kind="import" status="FAILED" />
          <Badge tone="brand" icon={<QrCode />}>
            Marca
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <Avatar name="Maria da Silva" size="sm" />
          <Avatar name="João Pereira" />
          <Avatar name="Ana Souza" size="lg" />
          <ProgressRing value={0.82} />
        </div>
        <Stepper steps={['Arquivo', 'Mapeamento', 'Revisão', 'Concluir']} current={1} />
        <KeyValue
          columns={2}
          items={[
            { label: 'Evento', value: 'Show de Verão' },
            { label: 'Data', value: '16/11/2026' },
            { label: 'Local', value: 'Arena Central' },
            { label: 'Capacidade', value: '1.500' },
          ]}
        />
        <div className="flex flex-col gap-2">
          <ListRow
            icon={<User />}
            title="Perfil"
            description="Dados da conta"
            to="/dev/design-system#perfil"
          />
          <ListRow
            icon={<Settings />}
            title="Preferências"
            trailing="Sistema"
            onClick={() => toast('Abrindo preferências')}
          />
        </div>
        <FilterBar>
          <SearchField value={search} onChange={setSearch} placeholder="Buscar" />
          <Select
            value={select}
            onValueChange={setSelect}
            placeholder="Status"
            options={[
              { value: 'a', label: 'Todos' },
              { value: 'b', label: 'Validados' },
            ]}
            aria-label="Status"
          />
        </FilterBar>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setLoadingTable((v) => !v)}>
            Alternar carregamento
          </Button>
        </div>
        <DataTable<DemoRow>
          caption="Clientes de exemplo"
          rows={DEMO_ROWS}
          rowKey={(r) => r.id}
          loading={loadingTable}
          onRowClick={(r) => toast(`Abrir ${r.name}`)}
          columns={[
            { key: 'name', header: 'Nome', sortable: true, cell: (r) => r.name },
            {
              key: 'doc',
              header: 'Documento',
              hideBelow: 'md',
              cell: (r) => <span className="font-mono tabular-nums">{r.document}</span>,
            },
            {
              key: 'status',
              header: 'Situação',
              cell: (r) => <StatusBadge kind="ticket" status={r.status} />,
            },
          ]}
        />
        <DataTable<DemoRow>
          rows={[]}
          rowKey={(r) => r.id}
          columns={[{ key: 'n', header: 'Nome', cell: (r) => r.name }]}
          empty={
            <EmptyState
              icon={<Users />}
              title="Nenhum cliente"
              description="Importe uma planilha para começar."
              action={<Button variant="brand">Importar</Button>}
            />
          }
        />
        <Pagination page={page} totalPages={9} total={212} onPageChange={setPage} />
      </Section>

      <Section title="Superfícies">
        <div className="grid gap-3 sm:grid-cols-2">
          <Card variant="solid">
            <CardHeader>
              <CardTitle>Solid</CardTitle>
              <CardDescription>Cartão sólido</CardDescription>
            </CardHeader>
            <CardContent>Conteúdo</CardContent>
            <CardFooter>
              <Button size="sm">Ação</Button>
            </CardFooter>
          </Card>
          <Card variant="highlight">
            <CardTitle>Destaque</CardTitle>
            <CardDescription>Ouro BRL sólido</CardDescription>
          </Card>
          <Card variant="outline">
            <CardTitle>Outline</CardTitle>
          </Card>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setSheet(true)}>Abrir folha</Button>
          <Button onClick={() => setModal(true)}>Abrir modal</Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            Desativar usuário
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">Menu</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Conta</DropdownMenuLabel>
              <DropdownMenuItem>
                <User /> Perfil
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <Trash2 /> Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip content="Dica de ferramenta">
            <Button variant="ghost">Tooltip</Button>
          </Tooltip>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost">Popover</Button>
            </PopoverTrigger>
            <PopoverContent>Conteúdo flutuante com foco gerenciado.</PopoverContent>
          </Popover>
        </div>
        <Tabs defaultValue="um">
          <TabsList>
            <TabsTrigger value="um">Resumo</TabsTrigger>
            <TabsTrigger value="dois">Detalhes</TabsTrigger>
          </TabsList>
          <TabsContent value="um">Conteúdo do resumo.</TabsContent>
          <TabsContent value="dois">Conteúdo dos detalhes.</TabsContent>
        </Tabs>
      </Section>

      <Section title="Feedback">
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => toast.success('Ingresso validado', { duration: 4000 })}>
            Toast sucesso
          </Button>
          <Button variant="secondary" onClick={() => toast.error('Falha ao salvar', { duration: 7000 })}>
            Toast erro
          </Button>
        </div>
        <InlineAlert tone="info" title="Informação">
          Mensagem informativa.
        </InlineAlert>
        <InlineAlert tone="success" title="Tudo certo">
          Operação concluída.
        </InlineAlert>
        <InlineAlert tone="warning" title="Atenção">
          Revise os dados antes de continuar.
        </InlineAlert>
        <InlineAlert tone="danger" title="Erro">
          Não foi possível concluir.
        </InlineAlert>
        <div className="flex items-center gap-4">
          <Spinner showLabel />
          <Skeleton className="h-6 w-40" />
        </div>
        <Card>
          <ErrorState onRetry={() => toast('Tentando novamente')} />
        </Card>
        <Card className="h-48 overflow-hidden p-0">
          <LoadingScreenPreview />
        </Card>
      </Section>

      <Sheet
        open={sheet}
        onOpenChange={setSheet}
        title="Mais opções"
        description="Folha inferior no mobile, painel lateral no desktop."
        footer={
          <Button variant="primary" fullWidth onClick={() => setSheet(false)}>
            Concluir
          </Button>
        }
      >
        <div className="flex flex-col gap-2">
          <ListRow icon={<Users />} title="Usuários" chevron />
          <ListRow icon={<Ticket />} title="Ingressos" chevron />
        </div>
      </Sheet>
      <Modal
        open={modal}
        onOpenChange={setModal}
        title="Modal de exemplo"
        description="Foco preso e Esc fecha."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(false)}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => setModal(false)}>
              Salvar
            </Button>
          </>
        }
      >
        <Field label="Nome">
          <Input />
        </Field>
      </Modal>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Desativar usuário"
        description="Carlos não poderá mais entrar no sistema. Você pode reativá-lo depois."
        confirmLabel="Desativar usuário"
        tone="danger"
        onConfirm={() => new Promise<void>((resolve) => setTimeout(resolve, 600))}
      />
      <Toaster />
    </AppShell>
  );
}

/** Pré-visualização contida do LoadingScreen (que normalmente ocupa a tela toda). */
function LoadingScreenPreview() {
  return (
    <div className="[&>div]:min-h-48">
      <LoadingScreen label="Carregando evento" />
    </div>
  );
}

/** Página de vitrine do design system (rota /dev/design-system). Exige um roteador acima (os links da navegação). */
export default function Showcase() {
  return <Demo />;
}
