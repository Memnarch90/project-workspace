CREATE TABLE IF NOT EXISTS travel_entries(
 owner_id TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,
 date TEXT NOT NULL,origin TEXT NOT NULL,destination TEXT NOT NULL,purpose TEXT NOT NULL DEFAULT '',
 miles REAL NOT NULL CHECK(miles>=0),rate REAL CHECK(rate>=0),status TEXT NOT NULL CHECK(status IN ('Booked','Completed','Cancelled')),
 claimed INTEGER NOT NULL DEFAULT 0 CHECK(claimed IN (0,1)),idp_linked INTEGER NOT NULL DEFAULT 0 CHECK(idp_linked IN (0,1)),
 PRIMARY KEY(owner_id,id)
);
CREATE TABLE IF NOT EXISTS cpd_entries(
 owner_id TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,date TEXT NOT NULL,title TEXT NOT NULL,
 category TEXT NOT NULL,hours REAL NOT NULL CHECK(hours>=0),status TEXT NOT NULL CHECK(status IN ('Booked','Completed','Cancelled')),
 notes TEXT NOT NULL DEFAULT '',PRIMARY KEY(owner_id,id)
);
CREATE TABLE IF NOT EXISTS mileage_settings(
 owner_id TEXT PRIMARY KEY, version INTEGER NOT NULL, currency TEXT NOT NULL,
 default_rate REAL CHECK(default_rate>=0)
);
CREATE TABLE IF NOT EXISTS task_focus_exclusions(
 owner_id TEXT NOT NULL, task_id TEXT NOT NULL REFERENCES tasks(id), day TEXT NOT NULL,
 PRIMARY KEY(owner_id,task_id)
);
CREATE TABLE IF NOT EXISTS workspace_reset_requests(
 owner_id TEXT NOT NULL, operation_id TEXT NOT NULL, client_id TEXT NOT NULL,
 cursor INTEGER NOT NULL, counts_json TEXT NOT NULL, expires_at INTEGER NOT NULL,
 approved_at INTEGER, consumed_at INTEGER, PRIMARY KEY(owner_id,operation_id)
);
