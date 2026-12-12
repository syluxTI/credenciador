import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../utils/cn';
import { FILLED_CONTROL } from '../utils/tokens';
import { useFieldControl } from './field-context';

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

/** Campo "filled" (raio 16, fonte 16px). Herda id/aria-* do <Field> quando houver. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, ...rest }, ref) {
  const field = useFieldControl();
  return (
    <input ref={ref} {...field} {...stripUndefined(rest)} className={cn(FILLED_CONTROL, 'h-12', className)} />
  );
});

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, rows = 4, ...rest },
  ref,
) {
  const field = useFieldControl();
  return (
    <textarea
      ref={ref}
      rows={rows}
      {...field}
      {...stripUndefined(rest)}
      className={cn(FILLED_CONTROL, 'min-h-24 resize-y py-3', className)}
    />
  );
});

/** Props explícitas do chamador têm prioridade sobre as do Field, mas "undefined" não apaga as do Field. */
function stripUndefined<T extends object>(props: T): Partial<T> {
  return Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined)) as Partial<T>;
}
