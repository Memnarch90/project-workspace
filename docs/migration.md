# Install or upgrade Project Workspace 1.5

Use Node.js 22.23.2 or a later Node.js 22 release and run `npm ci` and `npm run build`. Run `npm start` and open **http://127.0.0.1:8767**. A new workspace shows an empty dashboard. Existing SQLite installations create the new tables on startup. Stop the browser server and local connector before copying or replacing the database.

## Hosted D1

Keep your own ignored `wrangler.jsonc`, GitHub owner and OAuth credentials, and D1 and KV bindings. Use `wrangler.example.jsonc` when creating a separate installation.

- For a new D1 database, apply `schema.sql`.
- Before upgrading an existing database, back it up and verify previous migrations through `0013-project-information.sql` are applied. Apply the new migration below before upgrading the Worker.
- Keep the previous Worker version and a database backup for rollback. Reverting Worker code leaves D1 changes in place.

The examples assume the binding is named `DB`. Test them against a local fixture with `--local` in place of `--remote`.

```powershell
# For a new database
npx wrangler d1 execute DB --remote --file schema.sql

# For an existing database
npx wrangler d1 execute DB --remote --file migrations/0014-travel-learning-and-reset.sql
```

After release approval, deploy to your neutral installation using `npm run deploy`. Verify sign-in, Projects, Travel and Learning. Reconnect MCP clients that need the new permissions.

Cloudflare stores hosted workspace data and OAuth state. GitHub verifies the owner's identity. An MCP provider may receive and store records its connector reads. Review cost, region, access and retention before using personal data.
