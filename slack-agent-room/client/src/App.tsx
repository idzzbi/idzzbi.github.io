import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
Check,
ChevronDown,
ChevronUp,
Loader2,
Plus,
RefreshCw,
Send,
Trash2,
X,
} from "lucide-react";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Task = State["tasks"][number];
type Agent = State["agents"][number];

const STATUS_LABEL: Record<Task["status"], string> = {
  pending: "대기 중",
  running: "답변 받는 중",
  done: "완료",
  failed: "실패",
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type TaskGroup = {
  key: string;
  label: string;
  subLabel: string;
  isToday: boolean;
  isYesterday: boolean;
  tasks: Task[];
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// 날짜 기준은 슬랙 원본 메시지 시각. 가져온 작업도 실제 작업한 날짜에 묶인다.
function taskDate(task: Task): Date {
  const slackSeconds = task.slackTs ? Number.parseFloat(task.slackTs) : NaN;
  return Number.isFinite(slackSeconds) && slackSeconds > 0
    ? new Date(slackSeconds * 1000)
    : new Date(task.createdAt);
}

function groupTasksByDate(tasks: Task[]): TaskGroup[] {
  const todayStart = startOfDay(new Date());
  const groups: TaskGroup[] = [];
  const byKey = new Map<string, TaskGroup>();
  for (const task of tasks) {
    const d = taskDate(task);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate(),
    ).padStart(2, "0")}`;
    let group = byKey.get(key);
    if (!group) {
      const diffDays = Math.round((todayStart - startOfDay(d)) / 86_400_000);
      const weekday = WEEKDAYS[d.getDay()] ?? "";
      const dateText =
        d.getFullYear() === new Date().getFullYear()
          ? `${d.getMonth() + 1}월 ${d.getDate()}일 (${weekday})`
          : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${weekday})`;
      group = {
        key,
        label: diffDays === 0 ? "오늘" : diffDays === 1 ? "어제" : dateText,
        subLabel: diffDays === 0 || diffDays === 1 ? dateText : "",
        isToday: diffDays === 0,
        isYesterday: diffDays === 1,
        tasks: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.tasks.push(task);
  }
  for (const group of groups) {
    group.tasks.sort(
      (a, b) => taskDate(b).getTime() - taskDate(a).getTime() || b.id - a.id,
    );
  }
  groups.sort((a, b) => b.key.localeCompare(a.key));
  return groups;
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const busy =
        data.syncing ||
        data.tasks.some((t) => t.status === "pending" || t.status === "running");
      return busy ? 4000 : false;
    },
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });

  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [agentsOpen, setAgentsOpen] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const knownAgents = useRef<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  // 날짜 섹션 체크(펼침) 상태. 값이 없으면 오늘만 체크해 오늘 결과만 보인다.
  const [openOverrides, setOpenOverrides] = useState<Record<string, boolean>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPrefix, setNewPrefix] = useState("");
  const [newMode, setNewMode] = useState<"relay" | "slack_auto">("relay");
  const [addError, setAddError] = useState("");

  const agents = state.data?.agents ?? [];
  // 배정은 전원 기본 체크. 새로 추가된 에이전트도 체크된 상태로 들어온다.
  useEffect(() => {
    const names = agents.map((a) => a.name);
    const fresh = names.filter((n) => !knownAgents.current.has(n));
    if (fresh.length > 0 || names.some((n) => !checked.includes(n) && knownAgents.current.size === 0)) {
      setChecked((prev) => [...new Set([...prev.filter((n) => names.includes(n)), ...fresh])]);
    } else {
      setChecked((prev) => prev.filter((n) => names.includes(n)));
    }
    knownAgents.current = new Set(names);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents.map((a) => a.name).join(",")]);

  const create = useMutation({
    mutationFn: () =>
      api.createTask({ title: title.trim(), instruction: instruction.trim(), agentNames: checked }),
    onSuccess: (res) => {
      if (res.started) {
        setTitle("");
        setInstruction("");
        setFormError("");
        setNotice(`작업 #${res.id} 지시를 보냈어요. 슬랙 스레드에서 답변이 모입니다.`);
      } else {
        setFormError(`지시는 저장했지만 시작하지 못했어요: ${res.error ?? "알 수 없는 오류"}`);
      }
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "지시를 보내지 못했어요."),
    onSettled: invalidate,
  });

  const sync = useMutation({
    mutationFn: () => api.syncFromSlack({}),
    onSuccess: (res) => {
      setNotice(
        res.started
          ? "슬랙에서 가져오는 중이에요. 잠시 후 결과가 반영됩니다."
          : `가져오기를 시작하지 못했어요: ${res.error ?? "알 수 없는 오류"}`,
      );
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "가져오기를 시작하지 못했어요."),
    onSettled: invalidate,
  });

  const addAgent = useMutation({
    mutationFn: () =>
      api.addAgent({
        name: newName.trim(),
        prefix: newPrefix.trim() || newName.trim(),
        mode: newMode,
      }),
    onSuccess: () => {
      setNewName("");
      setNewPrefix("");
      setAddError("");
      setAddOpen(false);
      setNotice("에이전트를 추가했어요.");
    },
    onError: (e) => setAddError(e instanceof Error ? e.message : "추가하지 못했어요."),
    onSettled: invalidate,
  });

  const removeAgent = useMutation({
    mutationFn: (id: number) => api.removeAgent({ id }),
    onError: (e) => setNotice(e instanceof Error ? e.message : "제거하지 못했어요."),
    onSettled: invalidate,
  });

  const deleteTasks = useMutation({
    mutationFn: () => api.deleteTasks({ ids: [...selected] }),
    onSuccess: (res) => {
      setSelected(new Set());
      setConfirmDelete(false);
      setNotice(`작업 ${res.deleted}개를 삭제했어요. 동기화해도 되살아나지 않습니다.`);
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "삭제하지 못했어요."),
    onSettled: invalidate,
  });

  function submitTask() {
    if (!instruction.trim()) {
      setFormError("지시 내용을 입력해 주세요.");
      return;
    }
    if (checked.length === 0) {
      setFormError("배정할 에이전트를 한 명 이상 체크해 주세요.");
      setAgentsOpen(true);
      return;
    }
    setFormError("");
    create.mutate();
  }

  function submitAgent(event: FormEvent) {
    event.preventDefault();
    if (!newName.trim()) {
      setAddError("에이전트 이름을 입력해 주세요.");
      return;
    }
    setAddError("");
    addAgent.mutate();
  }

  const tasks = state.data?.tasks ?? [];
  const groups = groupTasksByDate(tasks);
  // 기본값: 오늘만 체크(펼침)해서 오늘 결과만 보인다.
  // 오늘 작업이 없으면 가장 최근 날짜를 대신 펼쳐 빈 화면을 피한다.
  const hasTodayGroup = groups.some((g) => g.isToday);
  const isGroupOpen = (group: TaskGroup, index: number): boolean =>
    openOverrides[group.key] ?? (group.isToday || (!hasTodayGroup && index === 0));
  const anyGroupOpen = groups.some((g, i) => isGroupOpen(g, i));
  // 날짜 체크를 풀면 그 날짜 결과는 숨기고, 삭제 선택도 함께 해제한다.
  const toggleGroup = (group: TaskGroup, open: boolean) => {
    setOpenOverrides((prev) => ({ ...prev, [group.key]: open }));
    if (!open) {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const t of group.tasks) next.delete(t.id);
        return next;
      });
    }
  };
  const setAllGroupsOpen = (open: boolean) => {
    setOpenOverrides(Object.fromEntries(groups.map((g) => [g.key, open])));
    if (!open) setSelected(new Set());
  };
  const allSelected = tasks.length > 0 && tasks.every((t) => selected.has(t.id));
  const checkedSummary =
    checked.length === agents.length
      ? `전원 ${agents.length}명`
      : `${checked.length}명 선택됨`;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-5xl px-4 pb-10 pt-4">
        {/* 채널 바 */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1.5 text-sm font-extrabold text-[var(--on-accent)]">
            {state.data?.channelName ?? "#에이전트-지시"}
          </span>
          <span className="text-sm font-medium text-[var(--dim)]">
            {state.data?.lastSyncAt
              ? `마지막 가져오기 ${formatTime(state.data.lastSyncAt)}`
              : "아직 가져온 적 없음"}
          </span>
          <button
            type="button"
            onClick={() => sync.mutate()}
            disabled={sync.isPending || state.data?.syncing}
            className="ml-auto inline-flex items-center gap-1.5 rounded-full border-2 border-[var(--border)] bg-[var(--lime)] px-4 py-1.5 text-sm font-extrabold text-[var(--on-lime)] disabled:opacity-50"
          >
            {sync.isPending || state.data?.syncing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            슬랙에서 가져오기
          </button>
        </div>

        {notice && (
          <p role="status" className="mt-3 rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold">
            {notice}
          </p>
        )}

        {/* 새 지시 + 배정 에이전트 */}
        <div
          className="mt-4 grid gap-4 rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] p-4 shadow-[5px_5px_0_var(--accent)] md:grid-cols-[1fr_300px]"
        >
          <div className="flex flex-col gap-2">
            <label htmlFor="task-title" className="text-sm font-extrabold">
              새 지시
            </label>
            <input
              {...FIELDS.createTask.title}
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="제목 (비우면 지시 첫 줄 사용)"
              className="w-full rounded-xl border-2 border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base outline-none focus:border-[var(--accent)]"
            />
            <label htmlFor="task-instruction" className="sr-only">
              지시 내용
            </label>
            <textarea
              {...FIELDS.createTask.instruction}
              id="task-instruction"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="에이전트들에게 시킬 일을 적어 주세요. 예) 각자 삼성에스디에스 현재 주가 확인하고 알려줘."
              rows={4}
              className="w-full flex-1 resize-y rounded-xl border-2 border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base outline-none focus:border-[var(--accent)]"
            />
            {formError && (
              <p role="alert" className="text-sm font-bold text-[var(--danger)]">
                {formError}
              </p>
            )}
            <button
              type="button"
              onClick={submitTask}
              disabled={create.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3 text-base font-extrabold text-[var(--on-accent)] disabled:opacity-50"
            >
              {create.isPending ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <Send className="h-5 w-5" aria-hidden />
              )}
              지시 보내기
            </button>
          </div>

          {/* 배정 에이전트: 기본 접힘, 요약만 표시 */}
          <div className="flex flex-col rounded-xl bg-[var(--surface-alt)] p-3">
            <button
              type="button"
              onClick={() => setAgentsOpen((v) => !v)}
              aria-expanded={agentsOpen}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="text-sm font-extrabold">
                배정 에이전트 · {checkedSummary}
              </span>
              {agentsOpen ? (
                <ChevronUp className="h-5 w-5 shrink-0" aria-hidden />
              ) : (
                <ChevronDown className="h-5 w-5 shrink-0" aria-hidden />
              )}
            </button>
            {!agentsOpen && (
              <p className="mt-1 text-sm font-medium text-[var(--dim)]">
                {agents.map((a) => a.name).join(" · ") || "에이전트 없음"}
              </p>
            )}
            {agentsOpen && (
              <div className="mt-2 flex flex-col gap-1">
                {agents.map((agent) => (
                  <AgentRow
                    key={agent.id}
                    agent={agent}
                    checked={checked.includes(agent.name)}
                    onToggle={(on) =>
                      setChecked((prev) =>
                        on ? [...prev, agent.name] : prev.filter((n) => n !== agent.name),
                      )
                    }
                    onRemove={() => removeAgent.mutate(agent.id)}
                  />
                ))}
                {addOpen ? (
                  <form onSubmit={submitAgent} className="mt-2 flex flex-col gap-2 rounded-xl bg-[var(--surface)] p-3">
                    <label htmlFor="agent-name" className="text-sm font-extrabold">
                      에이전트 추가
                    </label>
                    <input
                      {...FIELDS.addAgent.name}
                      id="agent-name"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="이름 (예: 클로드)"
                      className="w-full rounded-lg border-2 border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base outline-none"
                    />
                    <label htmlFor="agent-prefix" className="sr-only">
                      슬랙 답변 머리말
                    </label>
                    <input
                      {...FIELDS.addAgent.prefix}
                      id="agent-prefix"
                      value={newPrefix}
                      onChange={(e) => setNewPrefix(e.target.value)}
                      placeholder="답변 머리말 (예: [클로드], 비우면 이름 사용)"
                      className="w-full rounded-lg border-2 border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base outline-none"
                    />
                    <label htmlFor="agent-mode" className="sr-only">
                      응답 방식
                    </label>
                    <select
                      id="agent-mode"
                      value={newMode}
                      onChange={(e) => setNewMode(e.target.value as "relay" | "slack_auto")}
                      className="w-full rounded-lg border-2 border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base outline-none"
                    >
                      <option value="relay">뭉치가 대신 실행</option>
                      <option value="slack_auto">슬랙에서 자동 응답</option>
                    </select>
                    {addError && (
                      <p role="alert" className="text-sm font-bold text-[var(--danger)]">
                        {addError}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={addAgent.isPending}
                        className="flex-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-extrabold text-[var(--on-accent)] disabled:opacity-50"
                      >
                        추가
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddOpen(false)}
                        className="flex-1 rounded-lg border-2 border-[var(--border)] px-3 py-2 text-sm font-extrabold"
                      >
                        취소
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--accent)] px-3 py-2 text-sm font-extrabold text-[var(--accent)]"
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                    에이전트 추가
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 작업 목록 */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-extrabold">작업과 결과</h2>
          <span className="text-sm font-semibold text-[var(--dim)]">
            {tasks.length}개{groups.length > 0 ? ` · ${groups.length}일` : ""}
          </span>
          {groups.length > 1 && (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAllGroupsOpen(true)}
                className="rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-extrabold text-[var(--accent)]"
              >
                모두 펼치기
              </button>
              <button
                type="button"
                onClick={() => setAllGroupsOpen(false)}
                className="rounded-full bg-[var(--surface)] px-2.5 py-1 text-xs font-extrabold text-[var(--dim)]"
              >
                모두 접기
              </button>
            </span>
          )}
          {tasks.length > 0 && (
            <div className="ml-auto flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) =>
                    setSelected(e.target.checked ? new Set(tasks.map((t) => t.id)) : new Set())
                  }
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                전체 선택
              </label>
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    onClick={() => deleteTasks.mutate()}
                    disabled={deleteTasks.isPending || selected.size === 0}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger)] px-3 py-1.5 text-sm font-extrabold text-white disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {selected.size}개 정말 삭제
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-bold"
                  >
                    취소
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  disabled={selected.size === 0}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-extrabold text-[var(--danger)] disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  선택 삭제{selected.size > 0 ? ` (${selected.size})` : ""}
                </button>
              )}
            </div>
          )}
        </div>

        {state.isPending && <p className="mt-4 text-sm font-semibold text-[var(--dim)]">불러오는 중…</p>}
        {state.error && (
          <p role="alert" className="mt-4 text-sm font-bold text-[var(--danger)]">
            불러오지 못했어요. 새로고침해 주세요.
          </p>
        )}
        {state.data && tasks.length === 0 && (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--surface)] p-6 text-center">
            <p className="font-extrabold">아직 작업이 없어요.</p>
            <p className="mt-1 text-sm font-medium text-[var(--dim)]">
              위에서 새 지시를 보내거나, '슬랙에서 가져오기'로 채널의 기존 작업을 불러오세요.
            </p>
          </div>
        )}

        {groups.length > 0 && !anyGroupOpen && (
          <p className="mt-3 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--surface)] p-4 text-center text-sm font-bold text-[var(--dim)]">
            보이는 날짜가 없어요. 아래 날짜를 체크하면 그날 결과가 보여요.
          </p>
        )}

        <div className="mt-3 flex flex-col gap-5">
          {groups.map((group, index) => {
            const open = isGroupOpen(group, index);
            const doneCount = group.tasks.filter((t) => t.status === "done").length;
            const runningCount = group.tasks.filter(
              (t) => t.status === "pending" || t.status === "running",
            ).length;
            const groupSelectedCount = group.tasks.filter((t) => selected.has(t.id)).length;
            const groupAllSelected = groupSelectedCount === group.tasks.length;
            return (
              <section key={group.key} aria-label={`${group.label} 작업`}>
                <div
                  className={`flex items-center gap-2 rounded-2xl border-2 px-3 py-2 ${
                    group.isToday
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface-alt)]"
                  }`}
                >
                  <label
                    className="cursor-pointer p-0.5"
                    aria-label={`${group.label} 결과 보기`}
                  >
                    <input
                      type="checkbox"
                      checked={open}
                      onChange={(e) => toggleGroup(group, e.target.checked)}
                      className="h-5 w-5 accent-[var(--lime)]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group, !open)}
                    aria-expanded={open}
                    aria-label={`${group.label} 섹션 ${open ? "접기" : "펼치기"}`}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className="text-base font-extrabold">{group.label}</span>
                    {group.subLabel && (
                      <span
                        className={`text-sm font-semibold ${
                          group.isToday ? "opacity-80" : "text-[var(--dim)]"
                        }`}
                      >
                        {group.subLabel}
                      </span>
                    )}
                    <span
                      className={`ml-auto shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                        group.isToday
                          ? "bg-[var(--lime)] text-[var(--on-lime)]"
                          : "bg-[var(--surface)] text-[var(--dim)]"
                      }`}
                    >
                      {group.tasks.length}개
                      {doneCount > 0 ? ` · 완료 ${doneCount}` : ""}
                      {runningCount > 0 ? ` · 진행 ${runningCount}` : ""}
                      {groupSelectedCount > 0 && !groupAllSelected
                        ? ` · 선택 ${groupSelectedCount}`
                        : ""}
                    </span>
                    {open ? (
                      <ChevronUp className="h-5 w-5 shrink-0" aria-hidden />
                    ) : (
                      <ChevronDown className="h-5 w-5 shrink-0" aria-hidden />
                    )}
                  </button>
                </div>
                {open && (
                  <div className="mt-2 flex flex-col gap-3">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            for (const t of group.tasks) {
                              if (groupAllSelected) next.delete(t.id);
                              else next.add(t.id);
                            }
                            return next;
                          })
                        }
                        className="rounded-full bg-[var(--surface)] px-3 py-1 text-xs font-extrabold text-[var(--dim)]"
                      >
                        {groupAllSelected
                          ? `${group.label} 삭제 선택 해제`
                          : `${group.label} 삭제용 전체 선택`}
                      </button>
                    </div>
                    {group.tasks.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        selected={selected.has(task.id)}
                        onToggle={(on) =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (on) next.add(task.id);
                            else next.delete(task.id);
                            return next;
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}

function AgentRow({
  agent,
  checked,
  onToggle,
  onRemove,
}: {
  agent: Agent;
  checked: boolean;
  onToggle: (on: boolean) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-[var(--surface)] px-2 py-1">
      <label className="flex flex-1 cursor-pointer items-center gap-2 py-1">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onToggle(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-[var(--accent)]"
        />
        <span className="min-w-0">
          <span className="block truncate text-sm font-extrabold">
            {agent.name}
            <span className="ml-1.5 font-bold text-[var(--accent)]">{agent.prefix}</span>
          </span>
          <span className="block text-xs font-medium text-[var(--dim)]">
            {agent.kind === "gemini"
              ? "실제 Gemini API 호출"
              : agent.mode === "slack_auto"
                ? "슬랙에서 자동 응답"
                : "뭉치가 대신 실행"}
          </span>
        </span>
      </label>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${agent.name} 에이전트 제거`}
        className="shrink-0 rounded-full p-1.5 text-[var(--dim)]"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function TaskCard({
  task,
  selected,
  onToggle,
}: {
  task: Task;
  selected: boolean;
  onToggle: (on: boolean) => void;
}) {
  const finals = task.results.filter((r) => r.kind === "final");
  const intermediates = task.results.filter((r) => r.kind === "intermediate");
  const doneAgents = new Set(finals.map((r) => r.agentName));
  const orderedFinals = [...finals].sort((a, b) => {
    const ai = task.assigned.indexOf(a.agentName);
    const bi = task.assigned.indexOf(b.agentName);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const chipStyle =
    task.status === "done"
      ? "bg-[var(--lime)] text-[var(--on-lime)]"
      : task.status === "failed"
        ? "bg-[var(--danger)] text-white"
        : "bg-[var(--accent)] text-[var(--on-accent)]";

  return (
    <article className="rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-start gap-2">
        <label className="cursor-pointer p-1" aria-label={`작업 #${task.id} 선택`}>
          <input
            type="checkbox"
            checked={selected}
            onChange={(e) => onToggle(e.target.checked)}
            className="h-5 w-5 accent-[var(--accent)]"
          />
        </label>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-extrabold">
            <span className="mr-1.5 text-[var(--accent)]">#{task.id}</span>
            {task.title}
          </h3>
          <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
            {formatTime(taskDate(task).toISOString())}
            {task.completedAt ? ` · 완료 ${formatTime(task.completedAt)}` : ""}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold ${chipStyle}`}>
          {STATUS_LABEL[task.status]}
        </span>
      </div>

      <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-[var(--bg)] px-3 py-2 text-sm font-medium">
        {task.instruction}
      </p>

      {task.assigned.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {task.assigned.map((name) => (
            <span
              key={name}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-extrabold ${
                doneAgents.has(name)
                  ? "bg-[var(--lime)] text-[var(--on-lime)]"
                  : "bg-[var(--surface-alt)] text-[var(--dim)]"
              }`}
            >
              {doneAgents.has(name) && <Check className="h-3.5 w-3.5" aria-hidden />}
              {name}
              {doneAgents.has(name) ? " 답변 완료" : " 대기"}
            </span>
          ))}
        </div>
      )}

      {orderedFinals.map((r) => (
        <section key={r.id} className="mt-3 rounded-xl border-2 border-[var(--accent)] p-3">
          <h4 className="text-sm font-extrabold text-[var(--accent)]">{r.agentName} 최종 결과</h4>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{r.body}</p>
        </section>
      ))}

      {task.status !== "done" && intermediates.length > 0 && (
        <div className="mt-3 rounded-xl bg-[var(--surface-alt)] p-3">
          <h4 className="text-xs font-extrabold text-[var(--dim)]">진행 과정</h4>
          {intermediates.map((r) => (
            <p key={r.id} className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--dim)]">
              <span className="font-bold">{r.agentName}</span> · {r.body}
            </p>
          ))}
        </div>
      )}

      {task.results.length === 0 && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dim)]">
          {(task.status === "pending" || task.status === "running") && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          )}
          {task.status === "failed"
            ? "작업을 시작하지 못했어요."
            : "슬랙 스레드에서 답변을 기다리는 중이에요."}
        </p>
      )}
    </article>
  );
}
