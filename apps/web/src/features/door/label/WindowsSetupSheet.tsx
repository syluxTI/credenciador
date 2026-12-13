import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button, Sheet } from '@/design-system';
import { downloadWindowsLauncher, LAUNCHER_FILE_NAME, LAUNCHER_PROFILE_DIR } from './windows-launcher';

/** Passo a passo do computador do portão: driver da Brother (o mesmo do P-touch Editor), papel, padrão e Chrome. */
export function WindowsSetupSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // --user-data-dir: um Chrome separado, só do HorsePass. Sem ele, se outro Chrome já estiver aberto (até em segundo
  // plano, perto do relógio), o atalho só abre uma janela nele e o --kiosk-printing é ignorado: a janela de impressão
  // aparece pedindo confirmação.
  const flags = `--user-data-dir=${LAUNCHER_PROFILE_DIR} --kiosk-printing --app=${typeof window === 'undefined' ? '' : window.location.origin}/credenciamento/impressao`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(flags);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Configurar as impressoras no Windows"
      description="Faça uma vez em cada computador do portão. O atalho do HorsePass instala o driver da Brother e reconhece as impressoras."
    >
      <ol className="grid list-decimal gap-3 pl-5 text-body" data-testid="windows-setup">
        <li>
          Ligue as impressoras (QL-820NWB, QL-810W ou QL-800) na tomada e no computador pelo USB, cada uma com a fita
          DK-11201 (etiquetas de 29 x 90 mm) e a tampa fechada. Podem ser duas ou três no mesmo computador.
        </li>
        <li>Se a luz do botão Editor Lite estiver acesa, segure o botão até ela apagar. Acesa, o Windows vê a impressora como pendrive.</li>
        <li>
          Baixe o atalho do HorsePass e salve na área de trabalho deste computador:
          <Button
            size="sm"
            variant="primary"
            className="mt-2 flex"
            leftIcon={<Download aria-hidden="true" />}
            onClick={() => downloadWindowsLauncher()}
            data-testid="download-launcher"
          >
            Baixar atalho para Windows
          </Button>
          <span className="mt-2 block text-label text-fg-muted">
            Abra o arquivo {LAUNCHER_FILE_NAME} com dois cliques. Se o Windows avisar que protegeu o computador, toque em
            "Mais informações" e "Executar assim mesmo". Na primeira vez ele pede permissão de administrador ("Sim") para
            instalar o driver oficial da Brother, baixado de support.brother.com, e acertar as impressoras. Depois abre um
            Chrome separado, só do HorsePass. Para abrir sozinho ao ligar o computador, copie o arquivo para a pasta que abre
            com Windows + R, digitando shell:startup.
          </span>
        </li>
        <li>
          Abra sempre pelo atalho do HorsePass. Na primeira vez esse Chrome vem vazio: entre como credenciador. Ele abre direto em
          "Computador de impressão".
        </li>
        <li>
          Dê o nome deste computador (ex.: Portão A, um nome diferente em cada computador) e toque em "Usar este
          computador como host de impressão". Deixe a tela aberta o dia todo.
        </li>
        <li>
          Em "Impressoras deste computador" aparecem as impressoras ligadas, já como Impressora 1, 2 e 3. Toque em
          "Testar" em cada uma: o HorsePass descobre o rolo colocado e a etiqueta de teste sai. Cole o nome em cada
          impressora: o celular avisa em qual a etiqueta saiu.
        </li>
        <li>Ligou outra impressora depois? Feche o HorsePass e abra de novo pelo atalho.</li>
      </ol>
      <p className="mt-4 text-label text-fg-muted">
        Impressora "Desligada" ou que recusa o teste: confira o cabo, o rolo, a tampa e se a luz não está vermelha. As
        outras continuam imprimindo. Sem o atalho (programa de impressão fechado), a etiqueta sai só na impressora
        escolhida no Chrome, com os parâmetros abaixo.
      </p>
      <code className="mt-2 block break-all rounded-md bg-surface-muted p-2 text-label" data-testid="kiosk-flags">
        {flags}
      </code>
      <Button size="sm" variant="secondary" className="mt-2" onClick={() => void copy()}>
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
    </Sheet>
  );
}
