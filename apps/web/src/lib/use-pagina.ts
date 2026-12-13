import { useState } from 'react';

export function usePaginaFiltrada(chave: string): [number, (pagina: number) => void] {
  const [pagina, setPagina] = useState(1);
  const [ultimaChave, setUltimaChave] = useState(chave);
  if (chave !== ultimaChave) {
    setUltimaChave(chave);
    setPagina(1);
    return [1, setPagina];
  }
  return [pagina, setPagina];
}
