---
name: admin-staff-roles
description: Admin Users, Roles and per-person permission overrides in UtsavVibe, plus scoping by market/location. Use when adding a permission, changing roles, Users modal, auth.ts guards or lib/perms.tsx.
---

Also see skill `backend` "Add or change a permission".

- API `routes/users.ts` (`/api/admin/users`, `/roles`, `users.manage`), `permissions.ts` (`PERMISSION_GROUPS`, `DEFAULT_ROLES`, `ensureRoles()`), `auth.ts` (`guard`, `currentUser`, `withOverrides`, `orderLimits`, `ownOrdersId`, `requirePerm`, `marketScope`, `locationScope`).
- UI `Users.tsx`, `Roles.tsx`, `PermissionOverrides.tsx` (Role / Allow / Deny), `MarketAccess.tsx`, `LocationAccess.tsx`, `lib/perms.tsx` (`useCan`, `ROUTE_PERMS`), `components/admin/nav.ts`.
- Immutable rules: can't grant what you lack (also for overrides and market/location lists); only owners touch owners or assign Owner; no self role change/deactivate/delete or self market/location edits; always one active owner; role with users can't be deleted; Owner role locked; password reset/deactivate kills sessions.
- Edited roles are never overwritten by `ensureRoles()`: tell the user to tick new permissions.
- `Role.ownOrdersOnly` (Seller). Overrides: `AdminUser.permissionGrants/permissionRevokes`.
- Access changes go through roles, never hard-coded emails. UI hiding is convenience; API enforces.
- Test the 403 for a role lacking the key.
