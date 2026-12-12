import { idSchema, storedFileMetaSchema, uploadFileFieldsSchema } from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class StoredFileMetaDto extends createZodDto(storedFileMetaSchema) {}
export class UploadFileFieldsDto extends createZodDto(uploadFileFieldsSchema) {}
export class FileIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
