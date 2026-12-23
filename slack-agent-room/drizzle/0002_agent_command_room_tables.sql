DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  kind TEXT NOT NULL,
  mode TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  instruction TEXT NOT NULL,
  assigned_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  slack_ts TEXT,
  slack_task_no INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX tasks_slack_ts_idx ON tasks (slack_ts);
--> statement-breakpoint
CREATE TABLE results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  slack_ts TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE tombstones (
  slack_ts TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
