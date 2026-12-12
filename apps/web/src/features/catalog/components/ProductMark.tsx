import type { ProductLogoKey } from '@credenciador/shared';
import { useState, type ReactNode } from 'react';
import { cn, ProductLogo } from '@/design-system';
import { useLightThemeLogo } from '@/lib/logo-light-variant';

interface LogoProps {
  name: string;
  /** Logo oficial embarcado na PWA (chave), usado quando não há logo enviado. */
  logoKey: ProductLogoKey | null;
  /** Logo enviado pelo admin (GET /product-logos/:fileId). Tem prioridade sobre logoKey. */
  logoUrl?: string | null;
  /** Logo enviado para o tema claro. Sem ele, o app gera a versão clara a partir de `logoUrl`. */
  logoLightUrl?: string | null;
  height?: number;
}

/** Imagem enviada: nunca estica (altura fixa, largura pela proporção). Se falhar, cai para o embarcado ou o nome. */
function LogoOrFallback({ name, logoKey, logoUrl, logoLightUrl = null, height = 40, fallback }: LogoProps & { fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  // Logo enviado é feito para fundo escuro: no tema claro entra uma versão gerada no aparelho (branco vira escuro,
  // cores da marca ficam). Enquanto não fica pronta (ou se o logo já é escuro), a mesma imagem serve aos dois temas.
  const generated = useLightThemeLogo(logoUrl && !failed && !logoLightUrl ? logoUrl : null);
  const light = logoLightUrl ?? generated;
  if (logoUrl && !failed) {
    const image = (src: string, className = '') => (
      <img
        src={src}
        alt={name}
        style={{ height }}
        className={cn('w-auto max-w-full object-contain object-left', className)}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
    if (!light) return image(logoUrl);
    return (
      <>
        {image(logoUrl, 'so-escuro')}
        {image(light, 'so-claro')}
      </>
    );
  }
  if (logoKey) return <ProductLogo product={logoKey} height={height} />;
  return <>{fallback}</>;
}

/** Logo do produto (enviado, embarcado ou o nome). Sem logo, mostra o nome. */
export function ProductMark({ name, logoKey, logoUrl = null, logoLightUrl = null, height = 40 }: LogoProps) {
  return (
    <LogoOrFallback
      key={`${logoUrl ?? ''}|${logoLightUrl ?? ''}`}
      name={name}
      logoKey={logoKey}
      logoUrl={logoUrl}
      logoLightUrl={logoLightUrl}
      height={height}
      fallback={<span className="text-h3 text-fg">{name}</span>}
    />
  );
}

/** Só o logo (enviado ou embarcado); sem logo mostra `fallback` (ou nada). */
export function ProductLogoMark({ fallback = null, ...props }: LogoProps & { fallback?: ReactNode }) {
  return <LogoOrFallback key={`${props.logoUrl ?? ''}|${props.logoLightUrl ?? ''}`} {...props} fallback={fallback} />;
}
