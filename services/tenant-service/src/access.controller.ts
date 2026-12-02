import { Controller, Get, Inject, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type Principal, RequireRoles } from '@titan/authentication';
import { Roles } from '@titan/contracts';
import { ZBody } from '@titan/platform';
import type { z } from 'zod';
import { AccessService, SetRoles, SetSiteScope } from './access.service.js';

/** People and roles of the caller's own organisation (identity provider: Keycloak). */
@ApiTags('access')
@ApiBearerAuth()
@Controller('access')
export class AccessController {
  constructor(@Inject(AccessService) private readonly access: AccessService) {}

  @Get('people')
  @RequireRoles(Roles.TenantAdmin, Roles.Auditor)
  @ApiOperation({ summary: 'People of your organisation with their roles and recorded sites' })
  people(@CurrentUser() user: Principal) {
    return this.access.listPeople(user);
  }

  @Put('people/:id/roles')
  @RequireRoles(Roles.TenantAdmin)
  @ApiOperation({ summary: 'Set the roles of a person of your organisation (allow-listed roles only; takes effect at their next sign-in or token refresh)' })
  setRoles(@CurrentUser() user: Principal, @Param('id') id: string, @ZBody(SetRoles) body: z.infer<typeof SetRoles>) {
    return this.access.setRoles(user, id, body);
  }

  @Put('people/:id/sites')
  @RequireRoles(Roles.TenantAdmin)
  @ApiOperation({ summary: 'Record the sites a person works at (recorded only; records are not yet filtered by site)' })
  setSites(@CurrentUser() user: Principal, @Param('id') id: string, @ZBody(SetSiteScope) body: z.infer<typeof SetSiteScope>) {
    return this.access.setSiteScope(user, id, body);
  }
}
