/**
 * Definições SVG usadas pela matéria do design system. Montadas uma única vez na raiz do app.
 *
 * - #hp-grao    grão animado em overlay sobre o fundo plano (DS §05)
 * - #hp-goo     fusão líquida do controle de faixa (exemplos/range)
 * - #hp-knockout recorta o miolo da gota, deixando só a casca
 * - #hp-lente   refração de borda dos controles de vidro (exemplos/button, exemplos/modal)
 *
 * O mapa de deslocamento da lente é gerado aqui mesmo, em gradientes: nada é buscado na rede.
 */
export function SvgFilters() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
    >
      <defs>
        <filter id="hp-grao" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={3} stitchTiles="stitch" />
          <feColorMatrix
            type="matrix"
            values="0 0 0 0 0.5
                    0 0 0 0 0.5
                    0 0 0 0 0.5
                    0.6 0.6 0.6 0 0"
          />
        </filter>

        {/*
          Fusão líquida: o desvio precisa ser menor que a metade da espessura da barra, senão o
          limiar de alfa abaixo apaga o trilho. 4 mantém a barra inteira e ainda funde a gota.
        */}
        <filter id="hp-goo" x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="desfoque" />
          <feColorMatrix
            in="desfoque"
            type="matrix"
            values="1 0 0 0 0
                    0 1 0 0 0
                    0 0 1 0 0
                    0 0 0 13 -10"
            result="contraste"
          />
          <feComposite in="contraste" operator="atop" />
        </filter>

        <filter id="hp-knockout" colorInterpolationFilters="sRGB">
          <feColorMatrix
            type="matrix"
            values="1 0 0 0 0
                    0 1 0 0 0
                    0 0 1 0 0
                    -1 -1 -1 1 0"
          />
          <feComponentTransfer>
            <feFuncR type="linear" slope="3" intercept="-1" />
            <feFuncG type="linear" slope="3" intercept="-1" />
            <feFuncB type="linear" slope="3" intercept="-1" />
          </feComponentTransfer>
          <feComponentTransfer>
            <feFuncR type="table" tableValues="0 0 0 0 0 1 1 1 1 1" />
            <feFuncG type="table" tableValues="0 0 0 0 0 1 1 1 1 1" />
            <feFuncB type="table" tableValues="0 0 0 0 0 1 1 1 1 1" />
          </feComponentTransfer>
        </filter>

        <linearGradient id="hp-mapa-x" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000000" />
          <stop offset="0.5" stopColor="#808080" />
          <stop offset="1" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id="hp-mapa-y" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000000" />
          <stop offset="0.5" stopColor="#808080" />
          <stop offset="1" stopColor="#ffffff" />
        </linearGradient>
        <filter id="hp-lente" x="-20%" y="-20%" width="140%" height="140%">
          <feImage
            result="mapa"
            href="data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3CradialGradient id='r' cx='.5' cy='.5' r='.5'%3E%3Cstop offset='.55' stop-color='%23808080'/%3E%3Cstop offset='1' stop-color='%23ff8000'/%3E%3C/radialGradient%3E%3Crect width='160' height='160' fill='url(%23r)'/%3E%3C/svg%3E"
          />
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.4" result="suave" />
          <feDisplacementMap
            in="suave"
            in2="mapa"
            scale={14}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
