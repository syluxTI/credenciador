/** Tipos do gerador de vídeo Y4M de câmera falsa (gen-fake-camera.mjs). */
export declare const TEXTO_PADRAO: string;
export declare const SAIDA_PADRAO: string;
export declare const SAIDA_SEM_QR: string;
/** texto = null gera um vídeo sem QR Code (câmera "vazia"). */
export declare function gerarVideoFalso(
  saida?: string,
  texto?: string | null,
): { saida: string; texto: string | null; modulos: number; escala: number; quadros: number; largura: number; altura: number };
