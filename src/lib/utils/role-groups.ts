import { DEFAULT_ADMIN_GROUPS, parseGroupSetting } from './group-setting';

const DEFAULT_OPERATOR_GROUPS = 'Help Desk,Support Staff';

/**
 * The groups behind the roles, as they are configured. Only direct members
 * count, and `signIn` decides who may sign in at all.
 */
export function roleGroups() {
  return {
    signIn: parseGroupSetting(process.env.ALLOWED_LOGIN_GROUPS, DEFAULT_ADMIN_GROUPS),
    admin: parseGroupSetting(process.env.ADMIN_GROUPS, DEFAULT_ADMIN_GROUPS),
    operator: parseGroupSetting(process.env.OPERATOR_GROUPS, DEFAULT_OPERATOR_GROUPS),
  };
}
