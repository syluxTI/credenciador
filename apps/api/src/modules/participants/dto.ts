import {
  idSchema,
  listParticipantsQuerySchema,
  lookupParticipantByQrRequestSchema,
  participantDetailSchema,
  participantListResponseSchema,
  revealParticipantDocumentResponseSchema,
  updateParticipantPhoneRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ListParticipantsQueryDto extends createZodDto(listParticipantsQuerySchema) {}
export class ParticipantListResponseDto extends createZodDto(participantListResponseSchema) {}
export class ParticipantDetailDto extends createZodDto(participantDetailSchema) {}
export class LookupParticipantByQrDto extends createZodDto(lookupParticipantByQrRequestSchema) {}
export class UpdateParticipantPhoneDto extends createZodDto(updateParticipantPhoneRequestSchema) {}
export class RevealParticipantDocumentResponseDto extends createZodDto(revealParticipantDocumentResponseSchema) {}
export class CustomerIdParamDto extends createZodDto(z.object({ customerId: idSchema })) {}
