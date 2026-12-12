import { Global, Module } from '@nestjs/common';
import { FilesController, ProductLogosController } from './files.controller.js';
import { FilesService } from './files.service.js';

/** Global: `FilesService` serve perfil (foto) e pagamentos (comprovante). */
@Global()
@Module({ controllers: [FilesController, ProductLogosController], providers: [FilesService], exports: [FilesService] })
export class FilesModule {}
