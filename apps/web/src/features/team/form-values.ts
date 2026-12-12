import type { Role } from '@credenciador/shared';

export interface StaffFormValues {
  name: string;
  displayName: string;
  cpf: string;
  whatsapp: string;
  email: string;
  roles: Role[];
  teamName: string;
  leaderId: string;
}

export const EMPTY_STAFF_FORM: StaffFormValues = {
  name: '',
  displayName: '',
  cpf: '',
  whatsapp: '',
  email: '',
  roles: ['SELLER'],
  teamName: '',
  leaderId: '',
};
