/**
 * @nimphy/persistence/admin
 * Administrative PostgreSQL bootstrap and provisioning entry point.
 *
 * Kept separate from the normal `@nimphy/persistence` runtime barrel so that
 * application and Next.js server bundles never eagerly read `scripts/bootstrap.sql`
 * during module initialization.
 */

export {
  bootstrapDatabase,
  BOOTSTRAP_ROLES_SQL,
  getBootstrapRolesSql,
  getBootstrapDatabaseSql,
  loadBootstrapSqlSections,
  type RoleDriftPolicy,
  type BootstrapRolesOptions,
  type BootstrapOptions,
} from './migrations/bootstrap';
