// 슬랙 에이전트 지시실
//
// 지시는 슬랙 비공개 채널 #에이전트-지시(C0CU7UP6UMT)에 작업 메시지로
// 게시되고, 배정 에이전트들이 그 스레드에 [뮤즈]/[제미나이]/[피클] 머리말로
// 답한다. 슬랙 읽고 쓰기는 커넥터를 쓰는 에이전트 태스크(ctx.agent.spawnTask)가
// 맡고, 결과는 recordTaskUpdate / importSlackTasks 액션으로 저장된다.
// 동기화는 사용자가 '슬랙에서 가져오기'를 누를 때만 실행된다(정기 동기화 없음).

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

const CHANNEL_ID = "C0CU7UP6UMT";
const CHANNEL_NAME = "#에이전트-지시";

const DEFAULT_AGENTS = [
  { name: "뭉치", prefix: "[뮤즈]", kind: "muse" as const, mode: "relay" as const, sort: 0 },
  { name: "제미나이", prefix: "[제미나이]", kind: "gemini" as const, mode: "relay" as const, sort: 1 },
  { name: "피클", prefix: "[피클]", kind: "pickle" as const, mode: "slack_auto" as const, sort: 2 },
];

const resultInput = z.object({
  agentName: z.string().trim().min(1).max(60),
  kind: z.enum(["intermediate", "final"]),
  body: z.string().trim().min(1).max(20000),
  slackTs: z.string().max(40).nullable().optional(),
});

type ResultInput = z.infer<typeof resultInput>;
type TaskRow = typeof schema.tasks.$inferSelect;

function parseAssigned(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

async function ensureSeeded(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const flag = await db.select().from(schema.meta).where(eq(schema.meta.key, "agents_seeded"));
  if (flag.length > 0) return;
  await db.insert(schema.agents).values(DEFAULT_AGENTS);
  await db.insert(schema.meta).values({ key: "agents_seeded", value: "1" });
}

async function getMeta(ctx: Ctx, key: string): Promise<string | null> {
  const rows = await ctx.db<typeof schema>().select().from(schema.meta).where(eq(schema.meta.key, key));
  return rows[0]?.value ?? null;
}

async function setMeta(ctx: Ctx, key: string, value: string) {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.meta).where(eq(schema.meta.key, key));
  if (existing.length > 0) {
    await db.update(schema.meta).set({ value }).where(eq(schema.meta.key, key));
  } else {
    await db.insert(schema.meta).values({ key, value });
  }
}

// 전원 최종 답변 완료 시 중간 과정을 지우고 에이전트별 최종 결과 하나만 남긴다.
async function reconcileTask(ctx: Ctx, task: TaskRow): Promise<TaskRow> {
  const db = ctx.db<typeof schema>();
  const assigned = parseAssigned(task.assignedJson);
  const rows = await db
    .select()
    .from(schema.results)
    .where(eq(schema.results.taskId, task.id))
    .orderBy(asc(schema.results.id));
  const finalsByAgent = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    if (r.kind === "final") finalsByAgent.set(r.agentName, r);
  }
  const allDone =
    assigned.length > 0 && assigned.every((name) => finalsByAgent.has(name));
  const now = new Date();
  if (allDone) {
    const keep = new Set([...finalsByAgent.values()].map((r) => r.id));
    const drop = rows.filter((r) => !keep.has(r.id)).map((r) => r.id);
    if (drop.length > 0) {
      await db.delete(schema.results).where(inArray(schema.results.id, drop));
    }
    await db
      .update(schema.tasks)
      .set({ status: "done", completedAt: task.completedAt ?? now, updatedAt: now })
      .where(eq(schema.tasks.id, task.id));
  } else if (task.status !== "failed") {
    const status = rows.length > 0 || task.slackTs ? "running" : "pending";
    await db
      .update(schema.tasks)
      .set({ status, completedAt: null, updatedAt: now })
      .where(eq(schema.tasks.id, task.id));
  }
  const [fresh] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, task.id));
  return fresh ?? task;
}

// 같은 에이전트·종류·본문의 중복 기록은 한 번만 저장한다.
async function insertResults(ctx: Ctx, taskId: number, inputs: ResultInput[]) {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select()
    .from(schema.results)
    .where(eq(schema.results.taskId, taskId));
  const seen = new Set(existing.map((r) => `${r.agentName}|${r.kind}|${r.body}`));
  const fresh = inputs.filter((r) => {
    const key = `${r.agentName}|${r.kind}|${r.body}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length > 0) {
    await db.insert(schema.results).values(
      fresh.map((r) => ({
        taskId,
        agentName: r.agentName,
        kind: r.kind,
        body: r.body,
        slackTs: r.slackTs ?? null,
      })),
    );
  }
}

const agentOut = z.object({
  id: z.number(),
  name: z.string(),
  prefix: z.string(),
  kind: z.enum(["muse", "gemini", "pickle", "custom"]),
  mode: z.enum(["relay", "slack_auto"]),
});

export const Actions = {
  getState: defineAction({
    description: "에이전트 목록과 작업·결과, 마지막 동기화 시각을 반환합니다.",
    request: z.object({}),
    response: z.object({
      channelName: z.string(),
      agents: z.array(agentOut),
      tasks: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          instruction: z.string(),
          assigned: z.array(z.string()),
          status: z.enum(["pending", "running", "done", "failed"]),
          slackTs: z.string().nullable(),
          createdAt: z.string(),
          completedAt: z.string().nullable(),
          results: z.array(
            z.object({
              id: z.number(),
              agentName: z.string(),
              kind: z.enum(["intermediate", "final"]),
              body: z.string(),
              createdAt: z.string(),
            }),
          ),
        }),
      ),
      lastSyncAt: z.string().nullable(),
      syncing: z.boolean(),
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const agents = await db
        .select()
        .from(schema.agents)
        .orderBy(asc(schema.agents.sort), asc(schema.agents.id));
      const tasks = await db
        .select()
        .from(schema.tasks)
        .orderBy(desc(schema.tasks.id))
        .limit(100);
      const allResults =
        tasks.length > 0
          ? await db
              .select()
              .from(schema.results)
              .where(
                inArray(
                  schema.results.taskId,
                  tasks.map((t) => t.id),
                ),
              )
              .orderBy(asc(schema.results.id))
          : [];
      const lastSyncAt = await getMeta(ctx, "last_sync_at");
      const syncStartedAt = await getMeta(ctx, "sync_started_at");
      const syncing =
        syncStartedAt !== null &&
        Date.now() - Number(syncStartedAt) < 10 * 60 * 1000 &&
        (lastSyncAt === null || Number(syncStartedAt) > Date.parse(lastSyncAt));
      return {
        channelName: CHANNEL_NAME,
        agents: agents.map((a) => ({
          id: a.id,
          name: a.name,
          prefix: a.prefix,
          kind: a.kind,
          mode: a.mode,
        })),
        tasks: tasks.map((t) => ({
          id: t.id,
          title: t.title,
          instruction: t.instruction,
          assigned: parseAssigned(t.assignedJson),
          status: t.status,
          slackTs: t.slackTs,
          createdAt: t.createdAt.toISOString(),
          completedAt: t.completedAt?.toISOString() ?? null,
          results: allResults
            .filter((r) => r.taskId === t.id)
            .map((r) => ({
              id: r.id,
              agentName: r.agentName,
              kind: r.kind,
              body: r.body,
              createdAt: r.createdAt.toISOString(),
            })),
        })),
        lastSyncAt,
        syncing,
      };
    },
  }),

  addAgent: defineAction({
    description: "배정 가능한 에이전트를 목록에 추가합니다.",
    request: z.object({
      name: z.string().trim().min(1).max(30),
      prefix: z.string().trim().min(1).max(30),
      mode: z.enum(["relay", "slack_auto"]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.agents);
      if (existing.some((a) => a.name === args.name)) {
        throw new Error(`이미 '${args.name}' 에이전트가 있어요.`);
      }
      const prefix = args.prefix.startsWith("[") ? args.prefix : `[${args.prefix}]`;
      const [row] = await db
        .insert(schema.agents)
        .values({
          name: args.name,
          prefix,
          kind: "custom",
          mode: args.mode,
          sort: existing.length,
        })
        .returning();
      if (!row) throw new Error("에이전트를 추가하지 못했어요.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  removeAgent: defineAction({
    description: "에이전트를 배정 목록에서 제거합니다. 이미 배정된 작업 기록은 그대로 둡니다.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.agents).where(eq(schema.agents.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createTask: defineAction({
    description:
      "새 지시를 저장하고, 슬랙 #에이전트-지시에 게시해 배정 에이전트들의 답변을 받아 오도록 에이전트 태스크를 시작합니다.",
    request: z.object({
      title: z.string().trim().max(120).default(""),
      instruction: z.string().trim().min(1).max(4000),
      agentNames: z.array(z.string().trim().min(1).max(30)).min(1).max(20),
    }),
    response: z.object({ id: z.number(), started: z.boolean(), error: z.string().nullable() }),
    async handler(ctx, args) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const roster = await db.select().from(schema.agents).orderBy(asc(schema.agents.sort));
      const assigned = roster.filter((a) => args.agentNames.includes(a.name));
      if (assigned.length === 0) throw new Error("배정할 에이전트를 한 명 이상 골라 주세요.");
      const title =
        args.title || args.instruction.split("\n")[0]?.slice(0, 60) || "새 지시";
      const [task] = await db
        .insert(schema.tasks)
        .values({
          title,
          instruction: args.instruction,
          assignedJson: JSON.stringify(assigned.map((a) => a.name)),
          status: "pending",
        })
        .returning();
      if (!task) throw new Error("지시를 저장하지 못했어요.");

      const assignedLine = assigned
        .map((a) => (a.mode === "slack_auto" ? a.prefix : a.name))
        .join(", ");
      const autoLines = assigned
        .filter((a) => a.mode === "slack_auto")
        .map(
          (a) =>
            `${a.prefix} 배정: ${a.name}은(는) 이 스레드에 ${a.prefix} 머리말로 직접 답해 주세요.`,
        )
        .join("\n");
      const relayLines = assigned
        .filter((a) => a.mode === "relay")
        .map((a) => {
          if (a.kind === "muse")
            return `- 뭉치: 지시를 직접 수행하고, 결과를 이 스레드에 [뮤즈] 머리말로 게시하세요.`;
          if (a.kind === "gemini")
            return `- 제미나이: custom.gemini 커넥터로 실제 Gemini API를 호출해 지시에 대한 답을 받고, 그 답을 이 스레드에 [제미나이] 머리말로 게시하세요. 호출이 실패하면 실패 사실을 [제미나이] 머리말로 게시하세요.`;
          return `- ${a.name}: 뭉치가 ${a.name} 역할로 지시를 수행하고, 결과를 이 스레드에 ${a.prefix} 머리말로 게시하세요.`;
        })
        .join("\n");
      const autoNames = assigned.filter((a) => a.mode === "slack_auto").map((a) => a.name);

      const message = [
        `슬랙 에이전트 지시실의 새 작업 #${task.id}을(를) 처리해 주세요.`,
        ``,
        `1) 슬랙 커넥터로 비공개 채널 ${CHANNEL_NAME}(${CHANNEL_ID})에 아래 작업 메시지를 게시하세요.`,
        `---`,
        `📌 작업 #${task.id}: ${title}`,
        ``,
        `지시 내용:`,
        args.instruction,
        ``,
        `배정 에이전트: ${assignedLine}`,
        ...(autoLines ? [``, autoLines] : []),
        `---`,
        `게시 직후 recordTaskUpdate 액션을 taskId=${task.id}, slackTs=<게시된 메시지 ts>, results=[] 로 호출해 슬랙 ts를 먼저 저장하세요.`,
        ``,
        `2) 배정 에이전트별로 답을 모아 같은 스레드에 게시하세요.`,
        relayLines || `- (뭉치가 대신 실행할 에이전트 없음)`,
        ...(autoNames.length > 0
          ? [
              `- ${autoNames.join(", ")}: 슬랙에서 자동 응답하는 에이전트입니다. 답을 대신 지어내지 마세요. 스레드를 몇 차례 확인해 ${assigned
                .filter((a) => a.mode === "slack_auto")
                .map((a) => a.prefix)
                .join(", ")} 머리말 답변이 오면 그대로 수집하고, 끝내 오지 않으면 '답변 대기 중' 중간 기록만 남기세요.`,
            ]
          : []),
        ``,
        `3) 수집한 답변을 recordTaskUpdate 액션으로 저장하세요. taskId=${task.id}, results에는 에이전트별 항목을 넣되 agentName은 배정 이름 그대로(${assigned
          .map((a) => a.name)
          .join(", ")}), 최종 답변은 kind="final", 대기·진행 안내는 kind="intermediate"로 구분하세요. 본문에는 머리말을 빼고 답변 내용만 넣으세요. 다른 에이전트의 답을 지어내지 마세요.`,
      ].join("\n");

      const spawned = await ctx.agent.spawnTask(message, {
        expectsAction: "recordTaskUpdate",
        dedupeKey: `slack-task-${task.id}`,
      });
      if (!spawned.ok) {
        await db
          .update(schema.tasks)
          .set({ status: "failed", updatedAt: new Date() })
          .where(eq(schema.tasks.id, task.id));
        ctx.invalidateQueries();
        return { id: task.id, started: false, error: spawned.error };
      }
      ctx.invalidateQueries();
      return { id: task.id, started: true, error: null };
    },
  }),

  syncFromSlack: defineAction({
    description:
      "슬랙 #에이전트-지시 채널과 작업 스레드를 읽어 작업·결과를 가져오도록 에이전트 태스크를 시작합니다. 사용자가 버튼을 누를 때만 실행됩니다.",
    request: z.object({}),
    response: z.object({ started: z.boolean(), error: z.string().nullable() }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const roster = await db.select().from(schema.agents).orderBy(asc(schema.agents.sort));
      const prefixGuide = roster
        .map((a) => `${a.prefix} → agentName "${a.name}"`)
        .join(", ");
      const message = [
        `슬랙 에이전트 지시실 동기화를 수행해 주세요. 슬랙에는 아무것도 게시하지 마세요(읽기 전용).`,
        ``,
        `1) 슬랙 커넥터로 비공개 채널 ${CHANNEL_NAME}(${CHANNEL_ID})의 최근 메시지 50개를 읽으세요.`,
        `2) '작업 #N:' 또는 '[작업 #N]' 형식의 작업 메시지만 골라, 각 작업의 스레드 답변을 모두 읽으세요. 채널 소개·안내 메시지는 제외하세요.`,
        `3) 작업마다 제목, 지시 내용, 배정 에이전트 이름 목록(대괄호를 벗긴 이름. 예: [피클] → 피클), 부모 메시지 ts를 정리하세요.`,
        `4) 스레드 답변은 머리말 기준으로 에이전트별 구간으로 나누세요. 머리말 대응: ${prefixGuide}. [뭉치] 머리말도 agentName "뭉치"입니다. 한 답글 안에 여러 에이전트 구간이 있으면 각각 나누세요.`,
        `   - 실질적인 최종 답변은 kind="final", '답변 대기 중' 같은 진행·대기 안내는 kind="intermediate"로 구분하세요.`,
        `   - 본문에는 머리말을 빼고 내용만 넣으세요. 없는 답을 지어내지 마세요.`,
        `5) 정리한 전체 목록을 importSlackTasks 액션 한 번으로 저장하세요. 삭제된 작업은 서버가 알아서 제외합니다.`,
      ].join("\n");
      const spawned = await ctx.agent.spawnTask(message, {
        expectsAction: "importSlackTasks",
        dedupeKey: `slack-sync-${Date.now()}`,
      });
      if (!spawned.ok) return { started: false, error: spawned.error };
      await setMeta(ctx, "sync_started_at", String(Date.now()));
      ctx.invalidateQueries();
      return { started: true, error: null };
    },
  }),

  recordTaskUpdate: defineAction({
    description:
      "에이전트 태스크가 슬랙 게시 결과와 에이전트별 답변(중간/최종)을 작업에 기록합니다.",
    request: z.object({
      taskId: z.number().int().positive(),
      slackTs: z.string().max(40).nullable().optional(),
      status: z.enum(["running", "failed"]).optional(),
      results: z.array(resultInput).max(50).default([]),
    }),
    response: z.object({
      ok: z.boolean(),
      status: z.enum(["pending", "running", "done", "failed"]).nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, args.taskId));
      if (!task) return { ok: false, status: null };
      const patch: Partial<TaskRow> = { updatedAt: new Date() };
      if (args.slackTs) patch.slackTs = args.slackTs;
      if (args.status === "failed") patch.status = "failed";
      await db.update(schema.tasks).set(patch).where(eq(schema.tasks.id, task.id));
      await insertResults(ctx, task.id, args.results);
      const [updated] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, task.id));
      const reconciled = updated ? await reconcileTask(ctx, updated) : task;
      ctx.invalidateQueries();
      return { ok: true, status: reconciled.status };
    },
  }),

  importSlackTasks: defineAction({
    description:
      "동기화 태스크가 슬랙에서 읽어 온 작업·결과를 저장합니다. 삭제된 작업(툼스톤)은 되살리지 않습니다.",
    request: z.object({
      tasks: z
        .array(
          z.object({
            slackTs: z.string().min(1).max(40),
            slackTaskNo: z.number().int().positive().nullable().optional(),
            title: z.string().trim().min(1).max(200),
            instruction: z.string().trim().max(4000).default(""),
            assignedAgents: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
            results: z.array(resultInput).max(100).default([]),
          }),
        )
        .max(100),
    }),
    response: z.object({ ok: z.boolean(), imported: z.number(), skippedDeleted: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const stones = await db.select().from(schema.tombstones);
      const dead = new Set(stones.map((s) => s.slackTs));
      let imported = 0;
      let skippedDeleted = 0;
      for (const item of args.tasks) {
        if (dead.has(item.slackTs)) {
          skippedDeleted += 1;
          continue;
        }
        const [byTs] = await db
          .select()
          .from(schema.tasks)
          .where(eq(schema.tasks.slackTs, item.slackTs));
        // 지시실에서 만든 작업은 슬랙 작업 번호가 곧 작업 id다.
        const [byNo] =
          !byTs && item.slackTaskNo
            ? await db.select().from(schema.tasks).where(eq(schema.tasks.id, item.slackTaskNo))
            : [undefined];
        const existing = byTs ?? (byNo && !byNo.slackTs ? byNo : undefined);
        let task: TaskRow;
        if (existing) {
          await db
            .update(schema.tasks)
            .set({
              slackTs: item.slackTs,
              slackTaskNo: item.slackTaskNo ?? existing.slackTaskNo,
              assignedJson:
                item.assignedAgents.length > 0
                  ? JSON.stringify(item.assignedAgents)
                  : existing.assignedJson,
              updatedAt: new Date(),
            })
            .where(eq(schema.tasks.id, existing.id));
          const [fresh] = await db
            .select()
            .from(schema.tasks)
            .where(eq(schema.tasks.id, existing.id));
          task = fresh ?? existing;
        } else {
          const [row] = await db
            .insert(schema.tasks)
            .values({
              title: item.title,
              instruction: item.instruction || item.title,
              assignedJson: JSON.stringify(item.assignedAgents),
              status: "running",
              slackTs: item.slackTs,
              slackTaskNo: item.slackTaskNo ?? null,
            })
            .returning();
          if (!row) continue;
          task = row;
        }
        // 슬랙이 원본이다: 가져온 구간으로 결과를 교체한다.
        await db.delete(schema.results).where(eq(schema.results.taskId, task.id));
        await insertResults(ctx, task.id, item.results);
        await reconcileTask(ctx, task);
        imported += 1;
      }
      await setMeta(ctx, "last_sync_at", new Date().toISOString());
      ctx.invalidateQueries();
      return { ok: true, imported, skippedDeleted };
    },
  }),

  deleteTasks: defineAction({
    description:
      "선택한 작업을 일괄 삭제합니다. 슬랙 ts를 툼스톤으로 남겨 동기화로 되살아나지 않게 합니다.",
    request: z.object({ ids: z.array(z.number().int().positive()).min(1).max(200) }),
    response: z.object({ ok: z.boolean(), deleted: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tasks)
        .where(inArray(schema.tasks.id, args.ids));
      const stones = rows
        .filter((r) => r.slackTs)
        .map((r) => ({ slackTs: r.slackTs as string }));
      if (stones.length > 0) {
        const existing = await db.select().from(schema.tombstones);
        const have = new Set(existing.map((s) => s.slackTs));
        const fresh = stones.filter((s) => !have.has(s.slackTs));
        if (fresh.length > 0) await db.insert(schema.tombstones).values(fresh);
      }
      await db.delete(schema.results).where(inArray(schema.results.taskId, args.ids));
      await db.delete(schema.tasks).where(inArray(schema.tasks.id, args.ids));
      ctx.invalidateQueries();
      return { ok: true, deleted: rows.length };
    },
  }),
} satisfies ActionsModule;
