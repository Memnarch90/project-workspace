# Deletion and recovery

## Individual records

`delete_content` uses the record ID and expected version. Retry an identical request with the same operation ID.

- Tasks, milestones, To Do, Notes pages, notebooks, sections, people, interactions, risks and templates are archived. Their records and linked content remain available for recovery. Some types require a backup or administrator recovery.
- Travel, CPD, checklist steps, unapproved proposals, knowledge articles, and eligible screenshots, workstreams and projects are removed from live records. A knowledge article deletion removes its revisions and proposals. For a checklist step, use the parent details ID and version plus the step ID.
- Project and workstream deletion fails while links require them. Screenshot deletion is blocked when a note or revision may still reference it, including packed long notes. Use version 1 for workstreams, screenshots and unapproved proposals.
- Audit history and recovery copies may retain earlier content after an individual deletion.

## Full workspace reset

1. With a hosted connector granted `workspace:reset`, call `preview_workspace_reset` with a fresh operation ID.
2. In the signed-in owner dashboard, open **Backup / Restore → Review reset requests**. Match the connector and operation ID, review the affected counts and type **RESET WORKSPACE** in the form. The request expires after ten minutes.
3. Call `wipe_workspace` from the same connector with the same operation ID. If the workspace changed, request a fresh preview and repeat owner approval. An identical retry after success reports the completed reset again.

A live reset clears live records, attachment bytes stored by the app, in-app recovery, record history and write receipts. It keeps the schema, Worker configuration and sign-in. It retains a reset audit entry and a receipt for replay protection. Mixed-owner databases with old unscoped import records require administrator review before reset.

External backups, exports, browser drafts, copies already sent to connector providers and hosting-provider retention are outside the live reset. A full wipe has no in-app undo. Backup format 6 covers Travel, CPD, mileage settings, My Day exclusions and the previously supported modules. People, Internal Knowledge, source imports and audit history require database-level backup.
