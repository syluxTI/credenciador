import {
  IMPORT_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  VALIDATION_OUTCOME_LABELS,
  type ImportStatus,
  type TicketStatus,
  type ValidationOutcome,
} from '@credenciador/shared';
import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  Clock,
  FileCheck,
  FileUp,
  History,
  LoaderCircle,
  TriangleAlert,
  UserCheck,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import { Badge, type BadgeTone } from './Badge';

export type StatusKind = 'ticket' | 'validation' | 'user' | 'import';

interface StatusVisual {
  label: string;
  tone: BadgeTone;
  icon: LucideIcon;
  spin?: boolean;
}

const TICKET: Record<TicketStatus, StatusVisual> = {
  PENDING: { label: TICKET_STATUS_LABELS.PENDING, tone: 'info', icon: Clock },
  VALIDATED: { label: TICKET_STATUS_LABELS.VALIDATED, tone: 'success', icon: CircleCheck },
  REVOKED: { label: TICKET_STATUS_LABELS.REVOKED, tone: 'danger', icon: Ban },
};

const VALIDATION: Record<ValidationOutcome, StatusVisual> = {
  APPROVED: { label: VALIDATION_OUTCOME_LABELS.APPROVED, tone: 'success', icon: CircleCheck },
  DUPLICATE: { label: VALIDATION_OUTCOME_LABELS.DUPLICATE, tone: 'warning', icon: History },
  REVOKED: { label: VALIDATION_OUTCOME_LABELS.REVOKED, tone: 'danger', icon: CircleX },
};

const USER: Record<'active' | 'inactive', StatusVisual> = {
  active: { label: 'Ativo', tone: 'success', icon: UserCheck },
  inactive: { label: 'Inativo', tone: 'neutral', icon: UserX },
};

const IMPORT: Record<ImportStatus, StatusVisual> = {
  UPLOADED: { label: IMPORT_STATUS_LABELS.UPLOADED, tone: 'neutral', icon: FileUp },
  VALIDATED: { label: IMPORT_STATUS_LABELS.VALIDATED, tone: 'info', icon: FileCheck },
  PROCESSING: { label: IMPORT_STATUS_LABELS.PROCESSING, tone: 'brand', icon: LoaderCircle, spin: true },
  COMPLETED: { label: IMPORT_STATUS_LABELS.COMPLETED, tone: 'success', icon: CircleCheck },
  FAILED: { label: IMPORT_STATUS_LABELS.FAILED, tone: 'danger', icon: TriangleAlert },
  CANCELED: { label: IMPORT_STATUS_LABELS.CANCELED, tone: 'neutral', icon: CircleSlash },
};

const TABLES: Record<StatusKind, Record<string, StatusVisual>> = {
  ticket: TICKET,
  validation: VALIDATION,
  user: USER,
  import: IMPORT,
};

export interface StatusBadgeProps {
  kind: StatusKind;
  /** Valor do enum do shared (ex.: "PENDING") ou, para "user", "active" | "inactive". */
  status: string;
}

/** Estado com cor + ícone + texto (nunca só cor), rótulos pt-BR do shared. */
export function StatusBadge({ kind, status }: StatusBadgeProps) {
  const visual = TABLES[kind][status];
  if (!visual)
    return (
      <Badge tone="neutral" icon={<CircleDashed />}>
        {status}
      </Badge>
    );
  const Icon = visual.icon;
  return (
    <Badge tone={visual.tone} icon={<Icon className={visual.spin ? 'animate-spin-slow' : undefined} />}>
      {visual.label}
    </Badge>
  );
}
