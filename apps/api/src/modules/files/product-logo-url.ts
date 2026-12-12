/** Caminho público (relativo à origem) do logo de produto enviado por upload. */
export function productLogoUrl(fileId: string): string {
  return `/api/v1/product-logos/${fileId}`;
}
