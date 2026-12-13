import {
  CircleCheck,
  EllipsisVertical,
  Download,
  MonitorSmartphone,
  PlusSquare,
  Share,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Button,
  Card,
  InlineAlert,
  notify,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/design-system';
import { useInstallPrompt, type InstallPlatform } from '../use-install-prompt';

interface Step {
  icon: LucideIcon;
  title: string;
  text: ReactNode;
}

/** Lista numerada de passos, cada um com um ícone que reproduz o botão real do navegador. */
function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {steps.map((step, index) => (
        <li key={step.title} className="flex items-start gap-3 rounded-lg border border-line bg-surface p-3">
          <span
            className="grid size-11 shrink-0 place-items-center rounded-md bg-brand-soft text-brand-text"
            aria-hidden="true"
          >
            <step.icon className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-label text-fg-subtle">Passo {index + 1}</p>
            <p className="text-title text-fg">{step.title}</p>
            <p className="mt-0.5 text-body text-fg-muted">{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

const IOS_STEPS: Step[] = [
  {
    icon: Share,
    title: 'Toque em Compartilhar',
    text: 'No Safari, toque no botão de compartilhar (quadrado com seta para cima), na barra inferior ou superior.',
  },
  {
    icon: PlusSquare,
    title: 'Adicionar à Tela de Início',
    text: 'Role a lista de opções e toque em "Adicionar à Tela de Início".',
  },
  {
    icon: CircleCheck,
    title: 'Confirme com "Adicionar"',
    text: 'No iOS 26, deixe ligada a opção "Abrir como App Web" para o HorsePass abrir em tela cheia, sem a barra do Safari.',
  },
];

const ANDROID_STEPS: Step[] = [
  {
    icon: Download,
    title: 'Toque em "Instalar agora"',
    text: 'Se o botão aparecer acima, um toque basta. Confirme na janela do Chrome.',
  },
  {
    icon: EllipsisVertical,
    title: 'Ou use o menu do Chrome',
    text: 'Toque nos três pontinhos no canto superior e escolha "Instalar app" (ou "Adicionar à tela inicial").',
  },
  {
    icon: CircleCheck,
    title: 'Abra pelo ícone',
    text: 'O ícone do HorsePass aparece na tela inicial. Abra por ele para entrar mais rápido.',
  },
];

const DESKTOP_STEPS: Step[] = [
  {
    icon: MonitorSmartphone,
    title: 'Procure o ícone na barra de endereço',
    text: 'No Chrome ou Edge, clique no ícone de instalar à direita da barra de endereço.',
  },
  {
    icon: EllipsisVertical,
    title: 'Ou use o menu do navegador',
    text: 'Abra o menu e escolha "Instalar HorsePass" (Chrome) ou "Aplicativos > Instalar este site como um aplicativo" (Edge).',
  },
];

const TAB_LABEL: Record<InstallPlatform, string> = {
  ios: 'iPhone e iPad',
  android: 'Android',
  desktop: 'Computador',
};

/** /instalar — instruções por plataforma e botão de instalação quando o navegador oferece. */
export default function InstallPage() {
  const { platform, standalone, canPrompt, promptInstall } = useInstallPrompt();

  const onInstall = () => {
    void promptInstall().then((result) => {
      if (result === 'accepted') notify.success('Aplicativo instalado.');
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 md:py-10">
      <PageHeader
        back
        title="Instalar o aplicativo"
        description="Abra o HorsePass em tela cheia e receba os avisos de venda e da meta."
      />
      <div className="flex flex-col gap-4">
        {standalone ? (
          <InlineAlert tone="success" title="Aplicativo já instalado">
            Você está usando o HorsePass como aplicativo. Nada mais a fazer.
          </InlineAlert>
        ) : null}
        {canPrompt && !standalone ? (
          <Card variant="highlight" className="flex flex-col gap-3">
            <h2 className="text-h3">Instalar em um toque</h2>
            <p className="text-body opacity-90">Seu navegador permite instalar o aplicativo agora.</p>
            <div>
              <Button variant="secondary" size="lg" leftIcon={<Download />} onClick={onInstall}>
                Instalar agora
              </Button>
            </div>
          </Card>
        ) : null}

        <Tabs defaultValue={platform}>
          <TabsList aria-label="Escolha seu aparelho">
            {(['ios', 'android', 'desktop'] as const).map((key) => (
              <TabsTrigger key={key} value={key}>
                {TAB_LABEL[key]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="ios">
            <Steps steps={IOS_STEPS} />
            <InlineAlert tone="info" className="mt-3">
              No iPhone e no iPad use o Safari (ou o menu de compartilhar de outro navegador, no iOS 16.4 ou
              mais novo). O iOS não mostra botão de instalação: o caminho é pelo Compartilhar. Se você
              instalar, abra pelo ícone e entre uma vez, com internet, antes do evento: o acesso feito no Safari não vale para o ícone até você entrar por ele.
            </InlineAlert>
          </TabsContent>
          <TabsContent value="android">
            <Steps steps={ANDROID_STEPS} />
          </TabsContent>
          <TabsContent value="desktop">
            <Steps steps={DESKTOP_STEPS} />
          </TabsContent>
        </Tabs>

        <p className="text-caption text-fg-muted">
          Instalar é opcional: o HorsePass funciona no navegador. Os avisos no celular exigem o app na tela de início.
        </p>
      </div>
    </div>
  );
}
