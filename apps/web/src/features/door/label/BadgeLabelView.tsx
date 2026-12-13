import { QRCodeSVG } from 'qrcode.react';
import { useLayoutEffect, useRef } from 'react';
import './badge-label.css';
import { fitNameText, nameVariants } from './fit-name';
import { labelLine } from './label-line';

export interface BadgeLabelViewProps {
  name: string;
  tier?: string | null;
  category?: string | null;
  area?: string | null;
  /** Conteúdo do QR ("CRD1:..."): é a ÚNICA coisa que o QR carrega. */
  qrPayload: string;
}

/** Etiqueta 90 x 29 mm (fita 29 x 90 deitada): nome em MAIÚSCULAS à esquerda, tier (ou categoria) embaixo e QR de 23 mm à direita. */
export function BadgeLabelView({ name, tier, category, area, qrPayload }: BadgeLabelViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const line = labelLine({ tier, category, area });

  useLayoutEffect(() => {
    const boxEl = box.current;
    const textEl = text.current;
    if (!boxEl || !textEl) return;
    // O texto do nome é escrito aqui (e não pelo React): nomes que não cabem em 3 linhas nem a 6,5 pt são abreviados.
    fitNameText(boxEl, textEl, name);
    // A Inter pode terminar de carregar depois da primeira medida: mede de novo (antes da impressão, que espera a fonte).
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active) fitNameText(boxEl, textEl, name);
    });
    return () => {
      active = false;
    };
  }, [name, line]);

  return (
    <div className="badge-label" data-testid="badge-label">
      <div className="badge-label__name" ref={box}>
        <span ref={text} data-testid="badge-label-name" aria-label={nameVariants(name)[0]} />
        {line ? (
          <span className="badge-label__tier" data-testid="badge-label-tier">
            {line.toLocaleUpperCase('pt-BR')}
          </span>
        ) : null}
      </div>
      <div className="badge-label__qr" data-testid="badge-label-qr">
        <QRCodeSVG value={qrPayload} size={256} level="M" marginSize={2} bgColor="#ffffff" fgColor="#000000" />
      </div>
    </div>
  );
}
