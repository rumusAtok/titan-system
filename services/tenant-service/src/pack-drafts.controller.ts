import { Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type Principal, RequireRoles } from '@titan/authentication';
import { Roles } from '@titan/contracts';
import { uuidParam, ZBody } from '@titan/platform';
import type { z } from 'zod';
import { PackDraftsService, SaveDraft, UpdateDraft } from './pack-drafts.service.js';

/** Pack builder: drafts are checked and exported for review, never installed. */
@ApiTags('pack builder')
@ApiBearerAuth()
@Controller('pack-drafts')
@RequireRoles(Roles.TenantAdmin, Roles.PlatformAdmin)
export class PackDraftsController {
  constructor(@Inject(PackDraftsService) private readonly drafts: PackDraftsService) {}

  @Get('references')
  @ApiOperation({ summary: 'What a manifest may name: icons, pages, datasets, roles, capabilities and released packs' })
  references() {
    return this.drafts.references();
  }

  @Post('check')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check a manifest without saving it' })
  check(@ZBody(SaveDraft) body: z.infer<typeof SaveDraft>) {
    return this.drafts.check(body.manifest);
  }

  @Get()
  list(@CurrentUser() user: Principal) {
    return this.drafts.list(user);
  }

  @Post()
  @ApiOperation({ summary: 'Save a new draft (stored even while it has problems, which are returned)' })
  create(@CurrentUser() user: Principal, @ZBody(SaveDraft) body: z.infer<typeof SaveDraft>) {
    return this.drafts.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: Principal, @Param('id', uuidParam) id: string) {
    return this.drafts.get(user, id);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Save a draft (optimistic concurrency via expected_revision)' })
  update(@CurrentUser() user: Principal, @Param('id', uuidParam) id: string, @ZBody(UpdateDraft) body: z.infer<typeof UpdateDraft>) {
    return this.drafts.update(user, id, body);
  }

  @Get(':id/export')
  @ApiOperation({ summary: 'The manifest of a valid draft and the file it would become, for review' })
  export(@CurrentUser() user: Principal, @Param('id', uuidParam) id: string) {
    return this.drafts.exportManifest(user, id);
  }
}
