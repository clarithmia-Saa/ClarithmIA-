# Safe integration disconnect migration

This migration introduces an atomic disconnect operation to the existing tenant-scoped integration RPC.

- Deletes all encrypted credentials for exactly the integration and organization.
- Marks the integration disconnected.
- Preserves the integration row and its sync-run history.
- Rejects unknown or cross-tenant integration IDs through the existing tenant ownership guard.
- Leaves feedback and source records untouched; the API updates the source projection separately.
