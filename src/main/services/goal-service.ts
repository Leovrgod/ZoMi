import { randomUUID } from "node:crypto";
import type { GoalAction } from "../../shared/goal";
import { createGoalState, transitionGoal } from "../../shared/goal";
import type { GoalCheckpoint, GoalCriterion, GoalState } from "../../shared/domain";
import { redactSensitiveText } from "../../shared/pi-events";
import type { AppDatabase } from "../persistence/database";

export interface GoalProgress {
  summary: string;
  filesTouched?: string[];
  evidence?: string[];
}

export class GoalService {
  constructor(private readonly db: AppDatabase) {}
  get(threadId: string): GoalState | undefined {
    const stored = this.db.getGoalByThread(threadId);
    if (!stored) return undefined;
    const normalized = normalizeStoredGoal(stored);
    const current = normalized.goal;
    if (JSON.stringify(current) !== JSON.stringify(stored)) {
      this.db.upsertGoal(current);
      if (normalized.repairs.length > 0) {
        this.db.addGoalCheckpoint({
          id: randomUUID(),
          goalId: current.id,
          summary: "Repaired ambiguous acceptance criteria while restoring this local Goal; fresh verification evidence is required.",
          status: current.status,
          evidence: normalized.repairs,
          createdAt: current.updatedAt,
        });
      }
    }
    if (current.acceptanceCriteria.length > 0 || current.status === "completed" || current.status === "stopped") return current;
    const migrated: GoalState = { ...current, acceptanceCriteria: [objectiveCriterion(current.objective)], updatedAt: new Date().toISOString() };
    this.db.upsertGoal(migrated);
    this.db.addGoalCheckpoint({
      id: randomUUID(),
      goalId: migrated.id,
      summary: "Added the required objective acceptance criterion while restoring this local Goal.",
      status: migrated.status,
      evidence: ["Compatibility migration for a pre-criterion Goal Ledger record"],
      createdAt: migrated.updatedAt,
    });
    return migrated;
  }
  create(threadId: string, objective: string): GoalState {
    if (this.db.getGoalByThread(threadId)) throw new Error("This Thread already has a durable Goal; resume or complete it, or create a new Thread");
    const safeObjective = requiredText(objective, "Goal objective", 20_000);
    const base = createGoalState(threadId, safeObjective);
    const goal: GoalState = { ...base, acceptanceCriteria: [objectiveCriterion(safeObjective)] };
    this.db.upsertGoal(goal);
    return goal;
  }

  /**
   * Persist observable progress without asking the model to reconstruct the
   * long-lived Goal state from conversation memory. Callers must already have
   * validated paths against the active Project boundary.
   */
  recordProgress(threadId: string, progress: GoalProgress): GoalState {
    const current = this.get(threadId);
    if (!current) throw new Error("Goal not found");
    const summary = redactSensitiveText(progress.summary).trim().slice(0, 2_000);
    if (!summary) throw new Error("Goal progress summary is required");
    const filesTouched = [...new Set([
      ...current.filesTouched,
      ...(progress.filesTouched ?? []).map((path) => redactSensitiveText(path).trim().slice(0, 2_000)).filter(Boolean),
    ])].slice(0, 500);
    const evidence = (progress.evidence ?? [])
      .map((item) => redactSensitiveText(item).trim().slice(0, 2_000))
      .filter(Boolean)
      .slice(0, 100);
    const next: GoalState = {
      ...current,
      filesTouched,
      progressRevision: current.progressRevision + 1,
      consecutiveNoProgress: 0,
      checkpointSummary: summary,
      updatedAt: new Date().toISOString(),
    };
    this.db.upsertGoal(next);
    this.db.addGoalCheckpoint({
      id: randomUUID(),
      goalId: next.id,
      summary,
      status: next.status,
      evidence,
      createdAt: next.updatedAt,
    });
    return next;
  }
  dispatch(threadId: string, action: GoalAction): GoalState {
    const current = this.get(threadId);
    if (!current) throw new Error("Goal not found");
    const appliedAction = normalizeGoalAction(action);
    if (appliedAction.type === "checkpoint" && appliedAction.checkpoint.goalId !== current.id) {
      throw new Error("Goal checkpoint belongs to a different Goal");
    }
    let next = transitionGoal(current, appliedAction);
    if (appliedAction.type === "start" || appliedAction.type === "continue" || appliedAction.type === "resume") {
      next = {
        ...next,
        executionStartProgressRevision: current.progressRevision,
        consecutiveNoProgress: appliedAction.type === "start" ? 0 : current.consecutiveNoProgress,
      };
    }
    const verification = appliedAction.type === "verify" ? appliedAction.result : undefined;
    if (verification?.status === "passed") {
      // A passing verification ends the consecutive failed/skipped run even
      // when the Goal still needs more work for another criterion.
      next = { ...next, consecutiveNoProgress: 0 };
    } else if (verification) {
      const recentFailures = [...current.verification, verification].slice(-3);
      const repeatedFailures = recentFailures.length === 3 && recentFailures.every((result) => result.status !== "passed");
      const hasVerifiedProgress = current.progressRevision > current.executionStartProgressRevision;
      const consecutiveNoProgress = hasVerifiedProgress ? 0 : current.consecutiveNoProgress + 1;
      next = { ...next, consecutiveNoProgress };
      const noProgressLoop = consecutiveNoProgress >= 3;
      if (repeatedFailures || noProgressLoop) {
        const reasons = [
          repeatedFailures ? "three consecutive verification attempts failed or were skipped" : "",
          noProgressLoop ? "three consecutive failed or skipped attempts made no verified workspace progress" : "",
        ].filter(Boolean).join(" and ");
        next = {
          ...next,
          status: "blocked",
          blockers: [...next.blockers, {
            id: randomUUID(),
            blocker: "Goal safety guard: " + reasons + "; execution was paused to prevent an unattended loop.",
            attemptedPaths: recentFailures.map((result) => result.command ?? result.description),
            evidence: recentFailures.map((result) => result.output ?? result.description),
            unlockAction: "Inspect the verification evidence or permission decision, make verified workspace progress if needed, and resume the Goal explicitly.",
            createdAt: new Date().toISOString(),
          }],
          nextAction: "Inspect the repeated verification attempts before resuming",
        };
      }
    }
    this.db.upsertGoal(next);
    if (appliedAction.type === "checkpoint") {
      this.db.addGoalCheckpoint(appliedAction.checkpoint);
    } else {
      this.db.addGoalCheckpoint({
        id: randomUUID(),
        goalId: next.id,
        summary: checkpointSummary(appliedAction, next),
        status: next.status,
        evidence: checkpointEvidence(appliedAction),
        createdAt: next.updatedAt,
      });
    }
    return next;
  }
  checkpoint(goal: GoalState, summary: string, evidence: string[] = []): GoalState {
    const checkpoint = normalizeCheckpoint({ id: randomUUID(), goalId: goal.id, summary, status: goal.status, evidence, createdAt: new Date().toISOString() });
    const next = transitionGoal(goal, { type: "checkpoint", checkpoint });
    this.db.upsertGoal(next);
    this.db.addGoalCheckpoint(checkpoint);
    return next;
  }
}

function normalizeNoteAction(action: Extract<GoalAction, { type: "note" }>): Extract<GoalAction, { type: "note" }> {
  const text = requiredText(action.text, "Goal note", 2_000);
  const rationale = action.rationale === undefined ? undefined : boundedText(action.rationale, 2_000);
  return { ...action, text, rationale };
}

function normalizeGoalAction(action: GoalAction): GoalAction {
  switch (action.type) {
    case "start":
      return {
        ...action,
        objective: requiredText(action.objective, "Goal objective", 20_000),
        criteria: normalizeStartCriteria(action.criteria),
        tasks: action.tasks?.map((task) => ({ ...normalizeTask(task), status: "pending" as const, evidence: [] })),
      };
    case "edit":
      return {
        ...action,
        objective: action.objective === undefined ? undefined : requiredText(action.objective, "Goal objective", 20_000),
        criteria: action.criteria?.map(normalizeCriterion),
        tasks: action.tasks?.map(normalizeTask),
      };
    case "note": return normalizeNoteAction(action);
    case "pause": return { ...action, reason: action.reason === undefined ? undefined : boundedText(action.reason, 1_000) };
    case "verify": return { ...action, result: normalizeVerification(action.result) };
    case "checkpoint": return { ...action, checkpoint: normalizeCheckpoint(action.checkpoint) };
    case "block": return { ...action, blocker: normalizeBlocker(action.blocker) };
    case "stop": return { ...action, reason: action.reason === undefined ? undefined : boundedText(action.reason, 1_000) };
    case "complete": return { ...action, evidence: requiredText(action.evidence, "Goal completion evidence", 10_000) };
    default: return action;
  }
}

function normalizeCriterion(criterion: GoalState["acceptanceCriteria"][number]): GoalState["acceptanceCriteria"][number] {
  return { ...criterion, id: requiredText(criterion.id, "Goal criterion ID", 200), description: requiredText(criterion.description, "Goal criterion", 5_000), evidence: boundedArray(criterion.evidence, 100, 10_000) };
}

function normalizeStartCriteria(criteria: GoalCriterion[] | undefined): GoalCriterion[] | undefined {
  if (criteria === undefined) return undefined;
  if (criteria.length === 0) throw new Error("Goal start requires at least one acceptance criterion");
  const ids = new Set<string>();
  return criteria.map((criterion) => {
    const normalized = normalizeCriterion(criterion);
    if (ids.has(normalized.id)) throw new Error("Goal start cannot contain duplicate criterion IDs");
    ids.add(normalized.id);
    return { ...normalized, status: "pending" as const, evidence: [] };
  });
}

function normalizeTask(task: GoalState["pendingTasks"][number]): GoalState["pendingTasks"][number] {
  return { ...task, id: requiredText(task.id, "Goal task ID", 200), description: requiredText(task.description, "Goal task", 5_000), evidence: boundedArray(task.evidence, 100, 10_000) };
}

function normalizeVerification(result: GoalState["verification"][number]): GoalState["verification"][number] {
  return {
    ...result,
    command: result.command === undefined ? undefined : boundedText(result.command, 2_000),
    description: requiredText(result.description, "Verification description", 5_000),
    failureReason: result.failureReason === "workspace-changed" ? result.failureReason : undefined,
    criterionIds: result.criterionIds === undefined
      ? undefined
      : [...new Set(result.criterionIds.map((id) => boundedText(id, 200)).filter(Boolean))].slice(0, 100),
    output: result.output === undefined ? undefined : boundedText(result.output, 200_000),
  };
}

function normalizeCheckpoint(checkpoint: GoalCheckpoint): GoalCheckpoint {
  return { ...checkpoint, summary: requiredText(checkpoint.summary, "Goal checkpoint", 10_000), evidence: boundedArray(checkpoint.evidence, 100, 10_000) };
}

function normalizeBlocker(blocker: GoalState["blockers"][number]): GoalState["blockers"][number] {
  return {
    ...blocker,
    blocker: requiredText(blocker.blocker, "Goal blocker", 10_000),
    attemptedPaths: boundedArray(blocker.attemptedPaths, 100, 10_000),
    evidence: boundedArray(blocker.evidence, 100, 10_000),
    unlockAction: blocker.unlockAction === undefined ? undefined : boundedText(blocker.unlockAction, 10_000),
  };
}

function requiredText(value: string, label: string, max: number): string {
  const text = boundedText(value, max);
  if (!text) throw new Error(label + " cannot be empty");
  return text;
}

function boundedText(value: string, max: number): string {
  return redactSensitiveText(String(value)).trim().slice(0, max);
}

function boundedArray(values: string[], maxItems: number, maxText: number): string[] {
  return values.slice(0, maxItems).map((value) => boundedText(value, maxText)).filter(Boolean);
}

interface StoredGoalNormalization {
  goal: GoalState;
  repairs: string[];
}

function normalizeStoredGoal(goal: GoalState): StoredGoalNormalization {
  const normalized = normalizeProgressFields(goal);
  const acceptanceCriteria = normalized.acceptanceCriteria.slice(0, 100).map((criterion) => normalizeCriterion(criterion));
  const duplicateIds = duplicateValues(acceptanceCriteria.map((criterion) => criterion.id));
  const repairs: string[] = [];
  let repairedCriteria = acceptanceCriteria;
  let repairedVerification = normalized.verification.slice(0, 100).map(normalizeVerification);
  let repairedStatus = normalized.status;
  let repairedCurrentPhase = normalized.currentPhase;
  let repairedCheckpointSummary = normalized.checkpointSummary;
  let repairedNextAction = normalized.nextAction;
  let repairedUpdatedAt = normalized.updatedAt;

  if (duplicateIds.size > 0) {
    const occupiedIds = new Set(acceptanceCriteria.filter((criterion) => !duplicateIds.has(criterion.id)).map((criterion) => criterion.id));
    repairedCriteria = acceptanceCriteria.map((criterion, index) => {
      if (!duplicateIds.has(criterion.id)) return criterion;
      const originalId = criterion.id;
      const repairedId = occupiedIds.has(originalId) ? recoveredCriterionId(originalId, index, occupiedIds) : originalId;
      occupiedIds.add(repairedId);
      return { ...criterion, id: repairedId, status: "pending" as const, evidence: [] };
    });
    repairedVerification = repairedVerification.map((result) => result.criterionIds?.some((id) => duplicateIds.has(id))
      ? { ...result, criterionIds: undefined }
      : result);
    repairs.push("Duplicate acceptance criterion IDs were detected and assigned unique recovery IDs.");
    repairs.push("Evidence tied to the ambiguous criterion binding was cleared; fresh verification is required.");
    if (repairedStatus === "completed") {
      repairedStatus = "verifying";
      repairedCurrentPhase = "verification";
      repairedCheckpointSummary = "Goal completion was reopened because legacy criterion evidence had an ambiguous binding.";
      repairedNextAction = "Re-run verification and explicitly bind the result to each acceptance criterion";
      repairs.push("The completed status was reopened so the Goal cannot claim completion without unambiguous evidence.");
    }
    repairedUpdatedAt = new Date().toISOString();
  }

  return { goal: {
    ...normalized,
    status: repairedStatus,
    currentPhase: repairedCurrentPhase,
    objective: requiredText(normalized.objective, "Goal objective", 20_000),
    acceptanceCriteria: repairedCriteria,
    constraints: boundedArray(normalized.constraints, 100, 10_000),
    boundaries: boundedArray(normalized.boundaries, 100, 10_000),
    completedTasks: normalized.completedTasks.slice(0, 100).map((task) => normalizeTask(task)),
    pendingTasks: normalized.pendingTasks.slice(0, 100).map((task) => normalizeTask(task)),
    decisions: normalized.decisions.slice(0, 100).map((decision) => ({
      ...decision,
      decision: requiredText(decision.decision, "Goal decision", 10_000),
      rationale: boundedText(decision.rationale, 10_000),
    })),
    blockers: normalized.blockers.slice(0, 100).map(normalizeBlocker),
    filesTouched: boundedArray(normalized.filesTouched, 500, 2_000),
    verification: repairedVerification,
    checkpointSummary: requiredText(repairedCheckpointSummary, "Goal checkpoint summary", 10_000),
    nextAction: repairedNextAction === undefined ? undefined : boundedText(repairedNextAction, 10_000),
    updatedAt: repairedUpdatedAt,
  }, repairs };
}

function duplicateValues(values: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value));
}

function recoveredCriterionId(originalId: string, index: number, occupiedIds: Set<string>): string {
  const suffix = "-recovered-" + index;
  let candidate = originalId.slice(0, Math.max(1, 200 - suffix.length)) + suffix;
  let attempt = 1;
  while (occupiedIds.has(candidate)) {
    const attemptSuffix = suffix + "-" + attempt;
    candidate = originalId.slice(0, Math.max(1, 200 - attemptSuffix.length)) + attemptSuffix;
    attempt += 1;
  }
  return candidate;
}

function normalizeProgressFields(goal: GoalState): GoalState {
  const candidate = goal as GoalState & Partial<Pick<GoalState, "progressRevision" | "executionStartProgressRevision" | "consecutiveNoProgress">>;
  const progressRevision = Number.isInteger(candidate.progressRevision) && candidate.progressRevision >= 0
    ? candidate.progressRevision
    : goal.filesTouched.length;
  const executionStartProgressRevision = Number.isInteger(candidate.executionStartProgressRevision) && candidate.executionStartProgressRevision >= 0
    ? candidate.executionStartProgressRevision
    : progressRevision;
  const consecutiveNoProgress = Number.isInteger(candidate.consecutiveNoProgress) && candidate.consecutiveNoProgress >= 0
    ? candidate.consecutiveNoProgress
    : 0;
  if (progressRevision === candidate.progressRevision && executionStartProgressRevision === candidate.executionStartProgressRevision && consecutiveNoProgress === candidate.consecutiveNoProgress) return goal;
  return { ...goal, progressRevision, executionStartProgressRevision, consecutiveNoProgress };
}

function objectiveCriterion(objective: string): GoalCriterion {
  return {
    id: randomUUID(),
    description: "Objective evidence: " + redactSensitiveText(objective).trim().slice(0, 1_500),
    required: true,
    status: "pending",
    evidence: [],
  };
}

function checkpointSummary(action: GoalAction, next: GoalState): string {
  switch (action.type) {
    case "start": return "Goal execution started: " + next.objective;
    case "edit": return "Goal plan edited: " + next.objective;
    case "note": return "Goal " + action.kind + " recorded: " + action.text;
    case "begin_verification": return "Execution finished; verification is ready for evidence.";
    case "continue": return "Goal returned to execution for repair.";
    case "verify": return "Verification " + action.result.status + ": " + action.result.description;
    case "pause": return "Goal paused.";
    case "resume": return "Goal resumed.";
    case "block": return "Goal blocked: " + action.blocker.blocker;
    case "stop": return "Goal stopped.";
    case "complete": return "Goal completed with evidence: " + action.evidence;
    case "checkpoint": return action.checkpoint.summary;
  }
}

function checkpointEvidence(action: GoalAction): string[] {
  switch (action.type) {
    case "edit": return [action.objective ?? "", ...(action.criteria ?? []).map((criterion) => criterion.description), ...(action.tasks ?? []).map((task) => task.description)].filter(Boolean);
    case "verify": return [action.result.description, ...(action.result.output ? [action.result.output] : [])];
    case "complete": return [action.evidence];
    case "block": return [...action.blocker.attemptedPaths, ...action.blocker.evidence];
    case "note": return [action.text, ...(action.rationale ? [action.rationale] : [])];
    case "checkpoint": return action.checkpoint.evidence;
    default: return [];
  }
}
