import { Module } from '@nestjs/common';
import { bootstrapService, PlatformModule } from '@titan/platform';
import { AccessController } from './access.controller.js';
import { AccessService } from './access.service.js';
import { PackDraftsController } from './pack-drafts.controller.js';
import { PackDraftsService } from './pack-drafts.service.js';
import { PacksController } from './packs.controller.js';
import { PacksService } from './packs.service.js';
import { TenantController } from './tenant.controller.js';
import { TenantService } from './tenant.service.js';

@Module({
  imports: [PlatformModule.forRoot()],
  controllers: [TenantController, PacksController, AccessController, PackDraftsController],
  providers: [PacksService, TenantService, AccessService, PackDraftsService],
})
export class AppModule {}

await bootstrapService({
  module: AppModule,
  title: 'TITAN tenant-service',
  description:
    'Organisations, sites, departments, memberships, and the industry-pack registry: catalogue, tenant activation, entitlements, ' +
    'workspace navigation and dashboards.',
  migrations: new URL('../migrations', import.meta.url),
});
