// Gera um video Y4M (YUV4MPEG2, I420) com um QR Code — usado como "camera falsa" do Chrome nos
// testes e2e:  --use-fake-device-for-media-stream --use-file-for-fake-video-capture=<arquivo.y4m>
//
// Node puro (sem ffmpeg): a matriz do QR vem do pacote `qrcode` e os pixels sao escritos direto
// no plano Y (luminancia); os planos U e V ficam em 128 (cinza neutro).
//
// Uso: node scripts/gen-fake-camera.mjs [saida.y4m] [texto]
//      node scripts/gen-fake-camera.mjs --sem-qr [saida.y4m]   (so o fundo: camera apontada para o nada)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

export const TEXTO_PADRAO = 'CRD1:0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PASTA = resolve(dirname(fileURLToPath(import.meta.url)), '../.tmp');
export const SAIDA_PADRAO = resolve(PASTA, 'camera-qr.y4m');
export const SAIDA_SEM_QR = resolve(PASTA, 'camera-vazia.y4m');

const LARGURA = 640;
const ALTURA = 480;
const FPS = 10;
const QUADROS = 10; // 1 s de video; o Chrome repete o arquivo em laco
const BRANCO = 235; // faixa "de video" (16..235): vale tanto para leitura limitada quanto cheia
const PRETO = 16;
const FUNDO = 180; // cinza claro em volta do "papel" do QR

/**
 * @param {string} [saida] caminho do .y4m
 * @param {string | null} [texto] conteudo do QR; `null` gera um video sem QR nenhum
 */
export function gerarVideoFalso(saida = SAIDA_PADRAO, texto = TEXTO_PADRAO) {
  // Mesmo nivel de correcao (Q) usado pelo QRCodeSVG do ingresso.
  const qr = texto === null ? null : QRCode.create(texto, { errorCorrectionLevel: 'Q' });
  const modulos = qr?.modules.size ?? 0;
  const dados = qr?.modules.data ?? new Uint8Array(0);

  const zonaQuieta = 4; // modulos de margem branca (minimo da norma)
  const escala = Math.floor((ALTURA * 0.72) / (modulos + zonaQuieta * 2));
  const lado = (modulos + zonaQuieta * 2) * escala;

  const cabecalho = Buffer.from(`YUV4MPEG2 W${LARGURA} H${ALTURA} F${FPS}:1 Ip A1:1 C420jpeg\n`, 'ascii');
  const marcador = Buffer.from('FRAME\n', 'ascii');
  const tamanhoY = LARGURA * ALTURA;
  const tamanhoUV = (LARGURA / 2) * (ALTURA / 2);
  const partes = [cabecalho];

  for (let quadro = 0; quadro < QUADROS; quadro++) {
    const y = Buffer.alloc(tamanhoY, FUNDO);
    // o "ingresso" balanca alguns pixels a cada quadro (mao do usuario)
    const fase = (quadro / QUADROS) * Math.PI * 2;
    const x0 = Math.round((LARGURA - lado) / 2 + Math.cos(fase) * 12);
    const y0 = Math.round((ALTURA - lado) / 2 + Math.sin(fase) * 8);

    for (let py = 0; qr && py < lado; py++) {
      const linha = (y0 + py) * LARGURA;
      const my = Math.floor(py / escala) - zonaQuieta;
      for (let px = 0; px < lado; px++) {
        const mx = Math.floor(px / escala) - zonaQuieta;
        const dentro = mx >= 0 && my >= 0 && mx < modulos && my < modulos;
        y[linha + x0 + px] = dentro && dados[my * modulos + mx] ? PRETO : BRANCO;
      }
    }

    partes.push(marcador, y, Buffer.alloc(tamanhoUV, 128), Buffer.alloc(tamanhoUV, 128));
  }

  mkdirSync(dirname(saida), { recursive: true });
  writeFileSync(saida, Buffer.concat(partes));
  return { saida, texto, modulos, escala, quadros: QUADROS, largura: LARGURA, altura: ALTURA };
}

// Execucao direta pela linha de comando.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const semQr = args[0] === '--sem-qr';
  if (semQr) args.shift();
  const info = semQr
    ? gerarVideoFalso(args[0] ? resolve(args[0]) : SAIDA_SEM_QR, null)
    : gerarVideoFalso(args[0] ? resolve(args[0]) : undefined, args[1]);
  console.log(
    `Video falso gerado: ${info.saida}\n  ` +
      (info.texto === null ? 'sem QR' : `texto="${info.texto}" QR ${info.modulos}x${info.modulos} modulos, ${info.escala}px/modulo`) +
      `, ${info.largura}x${info.altura}, ${info.quadros} quadros`,
  );
}
