/** Identificador aleatório (requestId de validações, ids de correlação). */
export function newRequestId(): string {
  return crypto.randomUUID();
}
