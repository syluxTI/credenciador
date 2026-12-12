import { cn } from '../utils/cn';

interface ThemedProps {
  className?: string;
  /** Altura em px; a largura segue a proporção. */
  height?: number;
}

/** Cada logo entra duas vezes e o CSS esconde a que não serve ao tema (classes so-escuro / so-claro, doc 07). */
function Themed({ base, alt, className, height = 28 }: ThemedProps & { base: string; alt: string }) {
  const style = { height, width: 'auto' } as const;
  return (
    <span className={cn('inline-flex items-center', className)} data-logo={base}>
      <img src={`/brand/${base}_escuro.png`} alt={alt} className="so-escuro" style={style} draggable={false} />
      <img src={`/brand/${base}_claro.png`} alt={alt} className="so-claro" style={style} draggable={false} />
    </span>
  );
}

export type BrandName = 'brl' | 'experience';
export type ProductName = 'vanguard' | 'iron';

const BRAND_ALT: Record<BrandName, string> = { brl: 'BRL Educação', experience: 'Experience' };
const PRODUCT_ALT: Record<ProductName, string> = { vanguard: 'Vanguard', iron: 'Iron Business' };

/** Logo oficial BRL ou Experience, trocando entre as versões para fundo escuro e claro. */
export function BrandLogo({ brand, ...rest }: ThemedProps & { brand: BrandName }) {
  return <Themed base={brand} alt={BRAND_ALT[brand]} {...rest} />;
}

/** Logo oficial de produto (Vanguard, Iron Business). */
export function ProductLogo({ product, ...rest }: ThemedProps & { product: ProductName }) {
  return <Themed base={product} alt={PRODUCT_ALT[product]} {...rest} />;
}
