/** Without imports: the command line uses it too, and carries nothing of the web server. */

export type Role = 'owner' | 'admin' | 'agent' | 'light_agent' | 'collaborator' | 'viewer';

export const ROLE_HIERARCHY: Record<Role, number> = {
  owner: 6,
  admin: 5,
  agent: 4,
  light_agent: 3,
  collaborator: 2,
  viewer: 1,
};

/** How every API key begins. */
export const KEY_PREFIX = 'cliaas_';
