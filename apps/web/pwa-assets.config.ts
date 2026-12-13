import {
  combinePresetAndAppleSplashScreens,
  defineConfig,
  minimal2023Preset,
} from '@vite-pwa/assets-generator/config';

/**
 * Icones (favicon, app instalado, maskable, apple-touch) + splash screens do iOS gerados a partir da MARCA
 * (public/icone-horsepass.png: quadrado Ink com a marca em Paper, gerado da arte oficial).
 * Usado pelo vite-plugin-pwa (opcao `pwaAssets: { config: true }`): os PNGs sao gerados no build
 * direto em dist/ (nada de binario versionado) e os <link> entram sozinhos no index.html.
 */
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: combinePresetAndAppleSplashScreens(
    {
      ...minimal2023Preset,
      // A arte ja e "sangrada" (fundo ate a borda). O maskable ganha folga para a zona segura (circulo de 80%)
      // e o fundo e o mesmo Ink da marca, para nao aparecer moldura.
      transparent: { ...minimal2023Preset.transparent, padding: 0 },
      maskable: { ...minimal2023Preset.maskable, padding: 0.22, resizeOptions: { background: '#08080a' } },
      apple: { ...minimal2023Preset.apple, padding: 0.08, resizeOptions: { background: '#08080a' } },
    },
    {
      padding: 0.42,
      resizeOptions: { background: '#08080a', fit: 'contain' },
      darkResizeOptions: { background: '#08080a', fit: 'contain' },
      linkMediaOptions: { log: true, addMediaScreen: true, basePath: '/', xhtml: false },
      png: { compressionLevel: 9, quality: 60 },
      // ARMADILHA: na integracao com o vite-plugin-pwa o nome NAO pode ter subpasta
      // (o plugin grava direto em dist/ e nao cria diretorios => ENOENT no build).
      name: (paisagem, tamanho, escuro) =>
        `apple-splash-${paisagem ? 'paisagem' : 'retrato'}-${escuro ? 'escuro' : 'claro'}-${tamanho.width}x${tamanho.height}.png`,
    },
    // So iPhones: a equipe usa o celular. Aparelhos com a mesma resolucao compartilham arquivo.
    [
      'iPhone 17 Pro Max',
      'iPhone 17 Pro',
      'iPhone Air',
      'iPhone 17',
      'iPhone 16 Pro Max',
      'iPhone 16 Pro',
      'iPhone 16 Plus',
      'iPhone 16',
      'iPhone 16e',
      'iPhone 15 Pro Max',
      'iPhone 15 Pro',
      'iPhone 15 Plus',
      'iPhone 15',
      'iPhone 14 Pro Max',
      'iPhone 14 Pro',
      'iPhone 14 Plus',
      'iPhone 14',
      'iPhone 13 Pro Max',
      'iPhone 13 Pro',
      'iPhone 13',
      'iPhone 13 mini',
      'iPhone 12 Pro Max',
      'iPhone 12 Pro',
      'iPhone 12',
      'iPhone 12 mini',
      'iPhone 11 Pro Max',
      'iPhone 11 Pro',
      'iPhone 11',
      'iPhone XS Max',
      'iPhone XS',
      'iPhone XR',
      'iPhone X',
      'iPhone 8 Plus',
      'iPhone 8',
      'iPhone SE 4.7"',
    ],
  ),
  images: ['public/icone-horsepass.png'],
});
