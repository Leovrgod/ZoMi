import type { GoalCheckpoint, GoalCriterion, GoalState, GoalStatus, GoalTask, VerificationResult } from "./domain";

export type GoalAction =
  | { type: "start"; objective: string; criteria?: GoalCriterion[]; tasks?: GoalTask[] }
  | { type: "edit"; objective?: string; criteria?: GoalCriterion[]; tasks?: GoalTask[] }
  | { type: "note"; kind: GoalNoteKind; text: string; rationale?: string }
  | { type: "begin_verification" }
  | { type: "continue" }
  | { type: "pause"; reason?: string }
  | { type: "resume" }
  | { type: "verify"; result: VerificationResult }
  | { type: "checkpoint"; checkpoint: GoalCheckpoint }
  | { type: "block"; blocker: GoalState["blockers"][number] }
  | { type: "stop"; reason?: string }
  | { type: "complete"; evidence: string };

/**
 * Actions accepted from the renderer. Verification evidence, completion,
 * blockers, and durable checkpoints are main-process-owned; the renderer can
 * request execution controls and a real check but cannot fabricate ledger
 * evidence or state transitions.
 */
export type GoalDispatchAction = Exclude<GoalAction, { type: "verify" } | { type: "complete" } | { type: "checkpoint" } | { type: "block" }>;
export type GoalNoteKind = "decision" | "constraint" | "boundary";

/**
 * Calculate only observable Goal progress. Status alone is not evidence of
 * progress, so a planning/executing/verifying label never invents a percent.
 */
export function goalProgressPercent(goal: Pick<GoalState, "status" | "acceptanceCriteria" | "completedTasks" | "pendingTasks">): number {
  if (goal.status === "completed") return 100;
  const completedUnits = goal.completedTasks.length + goal.acceptanceCriteria.filter((criterion) => criterion.status === "satisfied").length;
  const totalUnits = goal.completedTasks.length + goal.pendingTasks.length + goal.acceptanceCriteria.length;
  return totalUnits > 0 ? Math.round((completedUnits / totalUnits) * 100) : 0;
}

const TRANSITIONS: Record<GoalStatus, GoalStatus[]> = {
  planning: ["executing", "paused", "stopped", "blocked"],
  executing: ["verifying", "paused", "blocked", "stopped"],
  verifying: ["executing", "completed", "blocked", "stopped"],
  paused: ["executing", "stopped"],
  blocked: ["executing", "paused", "stopped"],
  completed: [],
  stopped: [],
};

export function canTransition(from: GoalStatus, to: GoalStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transitionGoal(state: GoalState, action: GoalAction, now = new Date().toISOString()): GoalState {
  let nextStatus = state.status;
  let next = { ...state };
  switch (action.type) {
    case "start":
      if (state.status !== "planning") throw new Error("Only a planning Goal can start");
      nextStatus = "executing";
      next = { ...state, objective: action.objective, acceptanceCriteria: action.criteria ?? state.acceptanceCriteria, pendingTasks: action.tasks ?? state.pendingTasks, currentPhase: "execution", nextAction: action.tasks?.[0]?.description ?? state.nextAction };
      break;
    case "edit": {
      if (!["planning", "paused", "blocked"].includes(state.status)) throw new Error("Goal can only be safely edited while planning, paused, or blocked");
      if (action.objective === undefined && action.criteria === undefined && action.tasks === undefined) throw new Error("Goal edit must change an objective, criterion, or task");
      const objective = action.objective === undefined ? state.objective : action.objective.trim();
      if (!objective) throw new Error("Goal objective cannot be empty");
      const criteria = action.criteria === undefined ? state.acceptanceCriteria : mergeCriteria(state.acceptanceCriteria, action.criteria);
      const tasks = action.tasks === undefined ? undefined : mergeTasks([...state.completedTasks, ...state.pendingTasks], action.tasks);
      next = {
        ...state,
        objective,
        acceptanceCriteria: criteria,
        completedTasks: tasks?.completedTasks ?? state.completedTasks,
        pendingTasks: tasks?.pendingTasks ?? state.pendingTasks,
        checkpointSummary: "Goal plan updated; review the edited objective and acceptance criteria before continuing.",
        nextAction: state.status === "planning" ? "Review the updated Goal before starting" : state.nextAction,
      };
      break;
    }
    case "note": {
      if (state.status === "completed" || state.status === "stopped") throw new Error("Cannot update a terminal Goal");
      const text = action.text.trim();
      if (!text) throw new Error("Goal note cannot be empty");
      if (action.kind === "decision") {
        next = {
          ...state,
          decisions: [...state.decisions, { id: crypto.randomUUID(), decision: text, rationale: action.rationale?.trim() || "Recorded in the local Goal Ledger", createdAt: now }],
          checkpointSummary: "Decision recorded: " + text,
        };
      } else if (action.kind === "constraint") {
        next = { ...state, constraints: state.constraints.includes(text) ? state.constraints : [...state.constraints, text], checkpointSummary: "Constraint recorded: " + text };
      } else {
        next = { ...state, boundaries: state.boundaries.includes(text) ? state.boundaries : [...state.boundaries, text], checkpointSummary: "Boundary recorded: " + text };
      }
      break;
    }
    case "begin_verification":
      if (state.status !== "executing") throw new Error("Goal verification can only begin after execution");
      nextStatus = "verifying";
      next = { ...state, currentPhase: "verification", nextAction: "Run the required checks and record their evidence" };
      break;
    case "continue":
      if (state.status !== "verifying") throw new Error("Goal can only continue after verification review");
      nextStatus = "executing";
      next = { ...state, currentPhase: "repair", nextAction: "Repair the failed verification, then run the checks again" };
      break;
    case "pause":
      nextStatus = "paused";
      next = { ...state, nextAction: action.reason ?? state.nextAction };
      break;
    case "resume":
      if (!["paused", "blocked", "planning"].includes(state.status)) throw new Error("Cannot resume this Goal state");
      nextStatus = "executing";
      next = { ...state, currentPhase: state.currentPhase ?? "execution" };
      break;
    case "verify":
      if (state.status !== "executing" && state.status !== "verifying") throw new Error("Goal can only record verification while executing or verifying");
      nextStatus = "verifying";
      next = {
        ...state,
        acceptanceCriteria: updateCriteria(state.acceptanceCriteria, action.result),
        verification: [...state.verification, action.result],
        nextAction: action.result.status === "passed" ? state.nextAction : "Repair the failed verification",
      };
      break;
    case "checkpoint":
      next = { ...state, checkpointSummary: action.checkpoint.summary };
      break;
    case "block":
      nextStatus = "blocked";
      next = { ...state, blockers: [...state.blockers, action.blocker], nextAction: action.blocker.unlockAction };
      break;
    case "stop":
      nextStatus = "stopped";
      next = { ...state, nextAction: action.reason ?? "Stopped by user" };
      break;
    case "complete":
      if (state.status !== "verifying") throw new Error("Goal completion requires verification state");
      if (!state.verification.some((result) => result.status === "passed")) throw new Error("Goal completion requires passing verification evidence");
      if (state.acceptanceCriteria.some((criterion) => criterion.required && criterion.status !== "satisfied")) throw new Error("Goal completion requires every required acceptance criterion to be satisfied");
      nextStatus = "completed";
      next = { ...state, nextAction: action.evidence, checkpointSummary: action.evidence };
      break;
  }
  if (nextStatus !== state.status && !canTransition(state.status, nextStatus)) {
    throw new Error("Invalid Goal transition " + state.status + " -> " + nextStatus);
  }
  return { ...next, status: nextStatus, updatedAt: now };
}

function updateCriteria(criteria: GoalCriterion[], result: VerificationResult): GoalCriterion[] {
  if (!result.criterionIds?.length) return criteria;
  const criterionIds = new Set(result.criterionIds);
  return criteria.map((criterion) => criterionIds.has(criterion.id)
    ? { ...criterion, status: result.status === "passed" ? "satisfied" : "failed", evidence: [...criterion.evidence, result.output ?? result.description] }
    : criterion);
}

function mergeCriteria(previous: GoalCriterion[], requested: GoalCriterion[]): GoalCriterion[] {
  if (requested.length === 0) throw new Error("Goal edit requires at least one acceptance criterion");
  const requestedIds = new Set<string>();
  const next = requested.map((criterion) => {
    if (requestedIds.has(criterion.id)) throw new Error("Goal edit cannot contain duplicate criterion IDs");
    requestedIds.add(criterion.id);
    const existing = previous.find((candidate) => candidate.id === criterion.id);
    const description = criterion.description.trim();
    if (!description) throw new Error("Goal criterion cannot be empty");
    if (existing?.status === "satisfied" && existing.description.trim() !== description) throw new Error("Cannot change a satisfied acceptance criterion during a safe Goal edit");
    if (existing && existing.description.trim() === description) return { ...existing, required: criterion.required };
    return { ...criterion, description, status: "pending" as const, evidence: [] };
  });
  if (previous.some((criterion) => criterion.status === "satisfied" && !requestedIds.has(criterion.id))) {
    throw new Error("Cannot remove a satisfied acceptance criterion during a safe Goal edit");
  }
  return next;
}

function mergeTasks(previous: GoalTask[], requested: GoalTask[]): { completedTasks: GoalTask[]; pendingTasks: GoalTask[] } {
  const requestedIds = new Set<string>();
  const next = requested.map((task) => {
    if (requestedIds.has(task.id)) throw new Error("Goal edit cannot contain duplicate task IDs");
    requestedIds.add(task.id);
    const existing = previous.find((candidate) => candidate.id === task.id);
    const description = task.description.trim();
    if (!description) throw new Error("Goal task cannot be empty");
    if (existing?.status === "completed" && existing.description.trim() !== description) throw new Error("Cannot change a completed Goal task during a safe Goal edit");
    if (existing && existing.description.trim() === description) return { ...existing };
    return { ...task, description, status: "pending" as const, evidence: [] };
  });
  if (previous.some((task) => task.status === "completed" && !requestedIds.has(task.id))) {
    throw new Error("Cannot remove a completed Goal task during a safe Goal edit");
  }
  return {
    completedTasks: next.filter((task) => task.status === "completed"),
    pendingTasks: next.filter((task) => task.status !== "completed"),
  };
}

export function createGoalState(threadId: string, objective: string, now = new Date().toISOString()): GoalState {
  return {
    id: crypto.randomUUID(), threadId, objective, acceptanceCriteria: [], constraints: [], boundaries: [],
    status: "planning", currentPhase: "planning", completedTasks: [], pendingTasks: [], decisions: [],
    blockers: [], filesTouched: [], progressRevision: 0, executionStartProgressRevision: 0,
    consecutiveNoProgress: 0, verification: [], checkpointSummary: "Goal created; waiting to start.",
    createdAt: now, updatedAt: now,
  };
}
