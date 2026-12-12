import { Stepper } from '@/design-system';
import { IMPORT_STEPS } from '../steps';

export function ImportStepper({ current }: { current: number }) {
  return <Stepper steps={IMPORT_STEPS} current={current} />;
}
