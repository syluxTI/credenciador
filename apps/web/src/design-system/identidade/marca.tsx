import type { CSSProperties } from 'react';
import { cn } from '../utils/cn';

/**
 * Marca do HorsePass (DS §MARCA): o ingresso recortado com a cabeça de cavalo, só em Ink ou Paper.
 *
 * A arte vem de `public/brand/horsepass.png` — um PNG com transparência onde a tinta é opaca.
 * Ela entra como MÁSCARA sobre `currentColor`, nunca como imagem comum: assim a marca fica Paper
 * sobre Ink e Ink sobre Paper sozinha, que é a regra do DS ("sem outras cores"). Trocar a logo é
 * trocar esse arquivo.
 *
 * Altura na nav: 15-17px · no rodapé: 24px · no loader: clamp(44px, 9vw, 92px).
 */
export const LOGO_PNG = '/brand/horsepass.png';

/** Proporção da arte (largura ÷ altura), para o glifo nunca distorcer. */
export const LOGO_RAZAO = 388 / 512;

/** O glifo da marca, isolado — serve de selo e de ícone ao lado do nome. */
export function Glifo({ size = 16, className }: { size?: number; className?: string }) {
  const mascara: CSSProperties = {
    width: Math.round(size * LOGO_RAZAO * 100) / 100,
    height: size,
    backgroundColor: 'currentColor',
    maskImage: `url(${LOGO_PNG})`,
    maskSize: 'contain',
    maskRepeat: 'no-repeat',
    maskPosition: 'center',
    WebkitMaskImage: `url(${LOGO_PNG})`,
    WebkitMaskSize: 'contain',
    WebkitMaskRepeat: 'no-repeat',
    WebkitMaskPosition: 'center',
  };
  return <span aria-hidden="true" data-glifo="horsepass" className={cn('inline-block shrink-0', className)} style={mascara} />;
}

export interface WordmarkProps {
  /** Altura das lâminas em px; o texto acompanha. */
  height?: number;
  /** Só o glifo, sem o nome escrito. */
  glyphOnly?: boolean;
  className?: string;
}

/** Wordmark: o glifo e o nome em Chakra Petch, caixa alta com tracking largo. */
export function Wordmark({ height = 16, glyphOnly = false, className }: WordmarkProps) {
  return (
    <span
      className={cn('inline-flex items-center gap-2.5 text-fg', className)}
      role="img"
      aria-label="HorsePass"
    >
      {/*
        O símbolo é um retrato cheio de detalhe (perfuração, listras, cavalo): precisa de mais
        altura que a caixa do texto para continuar legível no tamanho de nav do DS (15-17px).
      */}
      <Glifo size={Math.round(height * 1.7)} />
      {glyphOnly ? null : (
        <span
          className="font-(family-name:--font-tech) font-semibold uppercase leading-none"
          style={{ fontSize: height * 0.82, letterSpacing: '0.18em' }}
        >
          HorsePass
        </span>
      )}
    </span>
  );
}

export type LogoProps = WordmarkProps;

/** Marca do app. Alias do wordmark: as telas pedem "a logo" e recebem o conjunto completo. */
export const Logo = Wordmark;

export interface BrandLoaderProps {
  size?: number;
  label?: string;
  className?: string;
}

/**
 * Carregamento do DS §07: o wordmark com uma barra de 1px que preenche por scaleX.
 * Sem pisca-pisca e sem spinner colorido — o movimento aqui é textura.
 */
export function BrandLoader({ size = 44, label = 'Carregando', className }: BrandLoaderProps) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn('inline-flex flex-col items-center gap-4', className)}
    >
      <Wordmark height={Math.max(14, Math.round(size * 0.36))} />
      <span
        aria-hidden="true"
        className="h-px w-full origin-left bg-(--fg) animate-avanca [animation-iteration-count:infinite]"
        style={{ width: size * 2.2 }}
      />
    </div>
  );
}
