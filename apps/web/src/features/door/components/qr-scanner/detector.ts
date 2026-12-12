/** Motor de leitura de QR: BarcodeDetector nativo quando suporta qr_code; senão ponyfill WASM (ZXing). */
export type ReaderEngine = 'native' | 'wasm';

export interface QrReader {
  readonly engine: ReaderEngine;
  /** Devolve os textos dos QR Codes encontrados no quadro atual do vídeo. */
  detect(video: HTMLVideoElement): Promise<string[]>;
}

/** Fábrica injetável (testes usam um detector falso). */
export type QrReaderFactory = () => Promise<QrReader>;

// A Shape Detection API não está no lib.dom.d.ts: tipagem mínima local.
interface DetectedCode {
  rawValue: string;
}
interface NativeDetector {
  detect(source: ImageBitmapSource): Promise<DetectedCode[]>;
}
interface NativeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

async function createNativeReader(): Promise<QrReader | null> {
  const Ctor = (globalThis as { BarcodeDetector?: NativeDetectorConstructor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    // Existir a classe não basta: em alguns sistemas ela existe mas não lê QR.
    const formats = await Ctor.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    const detector = new Ctor({ formats: ['qr_code'] });
    return {
      engine: 'native',
      detect: async (video) => (await detector.detect(video)).map((code) => code.rawValue),
    };
  } catch {
    return null;
  }
}

/** Maior lado do quadro entregue ao ZXing (reduzir o quadro corta o custo de CPU por leitura). */
const WASM_MAX_SIDE = 960;

/** Ponyfill WASM carregado sob demanda (o .wasm é auto-hospedado: ver motor-wasm.ts). */
export async function createWasmReader(): Promise<QrReader> {
  const { createWasmDetector } = await import('./motor-wasm');
  const detect = await createWasmDetector();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  if (!context) throw new Error('Canvas 2D indisponível');
  return {
    engine: 'wasm',
    detect: async (video) => {
      const { videoWidth: width, videoHeight: height } = video;
      if (!width || !height) return [];
      const scale = Math.min(1, WASM_MAX_SIDE / Math.max(width, height));
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      context.drawImage(video, 0, 0, w, h);
      return detect(context.getImageData(0, 0, w, h));
    },
  };
}

/** Escolhe o motor: nativo se existir e suportar QR; senão WASM. */
export const createDefaultReader: QrReaderFactory = async () => (await createNativeReader()) ?? createWasmReader();
