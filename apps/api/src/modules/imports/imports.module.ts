import { Module } from '@nestjs/common';
import { ImportProcessorService } from './import-processor.service.js';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';

/** Importação de planilhas XLSX/CSV (/imports): envio, mapeamento, análise, confirmação e relatório. Somente ADMIN. */
@Module({
  controllers: [ImportsController],
  providers: [ImportsService, ImportProcessorService],
})
export class ImportsModule {}
