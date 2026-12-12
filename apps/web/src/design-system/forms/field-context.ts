import { createContext, useContext } from 'react';

export interface FieldContextValue {
  id: string;
  hintId: string | undefined;
  errorId: string | undefined;
  invalid: boolean;
  required: boolean;
}

export const FieldContext = createContext<FieldContextValue | null>(null);

export interface FieldControlProps {
  id: string | undefined;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
  'aria-required': true | undefined;
}

/** Para controles customizados: devolve id/aria-* ligados ao <Field> pai (ou nada, fora de um Field). */
export function useFieldControl(): FieldControlProps {
  const ctx = useContext(FieldContext);
  if (!ctx)
    return {
      id: undefined,
      'aria-describedby': undefined,
      'aria-invalid': undefined,
      'aria-required': undefined,
    };
  const describedBy = [ctx.errorId, ctx.hintId].filter(Boolean).join(' ') || undefined;
  return {
    id: ctx.id,
    'aria-describedby': describedBy,
    'aria-invalid': ctx.invalid ? true : undefined,
    'aria-required': ctx.required ? true : undefined,
  };
}
