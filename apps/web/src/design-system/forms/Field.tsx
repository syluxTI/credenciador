import { CircleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { FieldContext, type FieldContextValue } from './field-context';

export interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

/** Liga rótulo visível, ajuda e erro ao controle filho (id, aria-describedby, aria-invalid). */
export function Field({ label, hint, error, required = false, children, className }: FieldProps) {
  const id = useId();
  const hasError = Boolean(error);
  const value: FieldContextValue = {
    id,
    hintId: hint ? `${id}-hint` : undefined,
    errorId: hasError ? `${id}-error` : undefined,
    invalid: hasError,
    required,
  };
  return (
    <FieldContext.Provider value={value}>
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={id} className="text-label text-fg">
          {label}
          {required ? (
            <span aria-hidden="true" className="ml-0.5 text-danger">
              *
            </span>
          ) : null}
        </label>
        {children}
        {hint ? (
          <p id={value.hintId} className="text-caption text-fg-subtle">
            {hint}
          </p>
        ) : null}
        <div aria-live="polite">
          {hasError ? (
            <p id={value.errorId} className="flex items-start gap-1.5 text-caption text-danger-text">
              <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}
        </div>
      </div>
    </FieldContext.Provider>
  );
}
