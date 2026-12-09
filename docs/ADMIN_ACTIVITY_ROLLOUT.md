# System Admin Activity Log

## Scope and audit sources

The panel security notes describe existing safeguards. No numbered revision sheet or additional trigger specification was found in the checkout. The implemented scope follows the three workflows requested. Confirm with the panel whether additional workflows require capture. See the [per-table trigger inventory](ADMIN_ACTIVITY_TRIGGER_INVENTORY.md).

| App action | Authorized backend and database writer | Events |
|---|---|---|
| User Management changes account status | Account management guard, adminUserService.setManagedUserStatus and service-role m1_set_account_status with verified requester ID | Deactivate/reactivate once per changed profile status, including School Admin actions in their school. Auth ban/unban reconciliation is external to the database transaction. Historical unchanged attempts stay in the source and are omitted from the feed. |
| Schools creates, renames or toggles a school | System Admin guard, schoolService and m1_create_school / m1_update_school | Creation, rename, activation, deactivation. Changing both name and status produces one event per change. A legacy school backfill is attributed to System. |
| User Management authorizes, resends or cancels an invitation | Verified System Admin, schoolAdminInvitations and m1_create_school_admin_invitation / m1_record_school_admin_invitation_email / m1_cancel_school_admin_invitation | Authorization, send/resend requests, recorded send failure and cancellation. The send request reserves the validity window before contacting the provider. Expiry is calculated on read. |
| Invitee accepts a setup link | Account route, schoolAdminInvitations and m1_accept_school_admin_invitation with verified user ID and link session time | Acceptance by the invitee and automatic School Admin role activation are separate existing events. Both identify the invitation. |

GET /api/admin/activity-log?page=1 uses authorizeSystemAdminRequest before reading the view. Its six fields are timestamp, actor ID, action, record type, record ID and event key. IDs survive display-name changes. Pages contain 25 entries and fetch one extra row. Sorting uses timestamp and a unique event key. New events arriving between requests can shift offset-based pages.

## ReadFlow-Staging verification and deployment

1. Select ReadFlow-Staging (project ref `oudfrdeqwotynihkkmze`) in Supabase SQL Editor. Run the entire [read-only verification SQL](../supabase/staging/verify_m1_admin_activity.sql). Retain the output. The three event tables must exist with RLS enabled. Compare the seven writer signatures and definitions with the school-aware functions above. Each must grant service_role EXECUTE and deny anon/authenticated EXECUTE. The account writer runs as invoker. The school and invitation writers run as definer. Verify their transactional event inserts.
2. Check the catalog for enabled `m1_school_events_never_deleted`, `m1_school_admin_events_append_only` and `m1_school_admin_events_no_truncate` (O or A). Confirm that the activity view and three new trigger names are free. Review inherited and column-level grants. Resolve prerequisite differences before proceeding. The older M1 proposals are separate releases.
3. Take and restore-check a fresh staging backup. Rehearse the single [20261209 migration](../supabase/migrations/20261209_m1_admin_activity.sql) on that copy. During authorized staging deployment, execute the entire file in SQL Editor as the migration owner. It contains a transaction and schema reload. If tracking SQL Editor deployments in the CLI ledger, record the applied version through the established release process.
4. Run the read-only verification SQL again. Expect a security-invoker view with the six feed fields. Check three new enabled triggers plus the existing guards. Compare the unrelated trigger definitions and handler fingerprints with the before snapshot. No browser role should have privileges on the four relations or individual columns. Service role has SELECT on all four, plus INSERT on account history for the invoker RPC. Verify writer definitions match the before snapshot.
5. Release the Express backend containing the new route. Build the frontend with `npm run build` in readflow and deploy it to the existing staging frontend. Check the demo below. If the application release needs to be reverted, restore the previous frontend and backend release and retain the audit history.

## Demo

On a disposable local database or authorized staging demo tenant, sign in as System Admin. Open Schools and create a demo school, then change its status. Open Activity Log and match the timestamp, actor ID and school ID. Change a managed account's status and check for one new account entry. Authorize a demo invitation from User Management and show the separate authorization and email-request entries. Use Previous/Next with over 25 events. Request the API without a session (401), then with a School Admin session (403).
