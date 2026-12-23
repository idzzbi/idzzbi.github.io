import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const agents = sqliteTable("agents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // Slack reply prefix, e.g. "[뮤즈]" for 뭉치.
  prefix: text("prefix").notNull(),
  kind: text("kind", { enum: ["muse", "gemini", "pickle", "custom"] }).notNull(),
  // relay: 뭉치가 실행해 슬랙에 게시 / slack_auto: 슬랙에서 직접 자동 응답
  mode: text("mode", { enum: ["relay", "slack_auto"] }).notNull(),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  instruction: text("instruction").notNull(),
  assignedJson: text("assigned_json").notNull(),
  status: text("status", { enum: ["pending", "running", "done", "failed"] })
    .notNull()
    .default("pending"),
  slackTs: text("slack_ts"),
  slackTaskNo: integer("slack_task_no"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

export const results = sqliteTable("results", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  taskId: integer("task_id").notNull(),
  agentName: text("agent_name").notNull(),
  kind: text("kind", { enum: ["intermediate", "final"] }).notNull(),
  body: text("body").notNull(),
  slackTs: text("slack_ts"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Slack ts of deleted tasks: sync must never resurrect them.
export const tombstones = sqliteTable("tombstones", {
  slackTs: text("slack_ts").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
