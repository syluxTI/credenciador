import { formatShortCodePartial, parseShortCode } from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Sheet } from '@/design-system';

export interface CodeEntrySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (code: string) => void;
}

/** Digitar o código curto do ingresso (XXXXX-XXXXX) quando a câmera não lê. */
export function CodeEntrySheet({ open, onOpenChange, onSubmit }: CodeEntrySheetProps) {
  const [value, setValue] = useState('');
  const [touched, setTouched] = useState(false);
  const valid = parseShortCode(value) !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!valid) return;
    onSubmit(value);
    setValue('');
    setTouched(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setValue('');
          setTouched(false);
        }
        onOpenChange(next);
      }}
      title="Digitar código"
      description="O código fica abaixo do QR Code no ingresso do cliente."
    >
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <Field label="Código do ingresso" error={touched && !valid ? 'Digite os 10 caracteres do código.' : undefined}>
          <Input
            value={value}
            onChange={(event) => setValue(formatShortCodePartial(event.target.value))}
            placeholder="XXXXX-XXXXX"
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            className="font-mono text-title tracking-widest uppercase"
          />
        </Field>
        <Button type="submit" variant="primary" size="xl" fullWidth disabled={!valid}>
          Validar código
        </Button>
      </form>
    </Sheet>
  );
}
