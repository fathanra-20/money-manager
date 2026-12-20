import {
  createFinanceTransaction,
  type DashboardTransaction,
} from "./financeService";
import type {
  RecurringFrequency,
  RecurringRuleFormValues,
} from "./financeSchemas";
import type { LocalAccount, LocalCategory } from "./localStore";

export type RecurringRule = {
  id: string;
  userId: string;
  name: string;
  kind: "expense" | "income" | "transfer";
  amount: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  notes: string | null;
  frequency: RecurringFrequency;
  nextRunDate: string;
  endDate: string | null;
  isActive: boolean;
  lastGeneratedDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DueOccurrenceResult = {
  dates: string[];
  nextRunDate: string;
  isActiveAfter: boolean;
};

export type MonthlyRecurringEstimate = {
  monthlyExpense: number;
  monthlyIncome: number;
  activeCount: number;
  dueCount: number;
};

export type PostRecurringResult = {
  createdTransactions: DashboardTransaction[];
  updatedRules: RecurringRule[];
  createdCount: number;
  skippedDuplicateCount: number;
  skippedInvalidCount: number;
  syncStateLabel: string | null;
};

const STORAGE_PREFIX = "arca.recurring.";
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function getStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function generateRuleId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rec-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function parseIsoDateUtc(isoDate: string): { year: number; month: number; day: number } {
  const match = ISO_DATE_REGEX.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Format tanggal tidak valid: ${isoDate}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function daysInUtcMonth(year: number, monthOneBased: number): number {
  return new Date(Date.UTC(year, monthOneBased, 0)).getUTCDate();
}

function formatUtcDate(year: number, monthOneBased: number, day: number): string {
  const y = String(year).padStart(4, "0");
  const m = String(monthOneBased).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function advanceRecurringDate(
  isoDate: string,
  frequency: RecurringFrequency,
): string {
  const { year, month, day } = parseIsoDateUtc(isoDate);

  if (frequency === "daily") {
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    return next.toISOString().slice(0, 10);
  }

  if (frequency === "weekly") {
    const next = new Date(Date.UTC(year, month - 1, day + 7));
    return next.toISOString().slice(0, 10);
  }

  if (frequency === "monthly") {
    const totalMonths = year * 12 + (month - 1) + 1;
    const nextYear = Math.floor(totalMonths / 12);
    const nextMonth = (totalMonths % 12) + 1;
    const clampedDay = Math.min(day, daysInUtcMonth(nextYear, nextMonth));
    return formatUtcDate(nextYear, nextMonth, clampedDay);
  }

  // yearly — clamps Feb 29 -> Feb 28 on non-leap years.
  const nextYear = year + 1;
  const clampedDay = Math.min(day, daysInUtcMonth(nextYear, month));
  return formatUtcDate(nextYear, month, clampedDay);
}

export function collectDueOccurrences(
  rule: RecurringRule,
  referenceDate = getTodayIsoDate(),
  maxOccurrences = 12,
): DueOccurrenceResult {
  if (!rule.isActive) {
    return {
      dates: [],
      nextRunDate: rule.nextRunDate,
      isActiveAfter: false,
    };
  }

  const dates: string[] = [];
  let cursor = rule.nextRunDate;
  const limit = Math.max(1, maxOccurrences);

  while (
    dates.length < limit &&
    cursor <= referenceDate &&
    (!rule.endDate || cursor <= rule.endDate)
  ) {
    dates.push(cursor);
    cursor = advanceRecurringDate(cursor, rule.frequency);
  }

  const isActiveAfter = !rule.endDate || cursor <= rule.endDate;
  return {
    dates,
    nextRunDate: cursor,
    isActiveAfter,
  };
}

export function isRuleDue(
  rule: RecurringRule,
  referenceDate = getTodayIsoDate(),
): boolean {
  return (
    rule.isActive &&
    rule.nextRunDate <= referenceDate &&
    (!rule.endDate || rule.nextRunDate <= rule.endDate)
  );
}

function toMonthlyFactor(frequency: RecurringFrequency): number {
  switch (frequency) {
    case "daily":
      return 30;
    case "weekly":
      return 4.33;
    case "monthly":
      return 1;
    case "yearly":
      return 1 / 12;
  }
}

export function computeMonthlyRecurringEstimate(
  rules: RecurringRule[],
  referenceDate = getTodayIsoDate(),
): MonthlyRecurringEstimate {
  let monthlyExpense = 0;
  let monthlyIncome = 0;
  let activeCount = 0;
  let dueCount = 0;

  for (const rule of rules) {
    if (!rule.isActive) continue;
    activeCount += 1;
    if (isRuleDue(rule, referenceDate)) {
      dueCount += 1;
    }
    const factor = toMonthlyFactor(rule.frequency);
    if (rule.kind === "expense") {
      monthlyExpense += rule.amount * factor;
    } else if (rule.kind === "income") {
      monthlyIncome += rule.amount * factor;
    }
  }

  return {
    monthlyExpense: Math.round(monthlyExpense),
    monthlyIncome: Math.round(monthlyIncome),
    activeCount,
    dueCount,
  };
}

function isValidStoredRule(item: unknown): item is RecurringRule {
  if (!item || typeof item !== "object") return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.userId === "string" &&
    typeof candidate.name === "string" &&
    (candidate.kind === "expense" ||
      candidate.kind === "income" ||
      candidate.kind === "transfer") &&
    typeof candidate.amount === "number" &&
    Number.isFinite(candidate.amount) &&
    candidate.amount > 0 &&
    typeof candidate.accountId === "string" &&
    (candidate.frequency === "daily" ||
      candidate.frequency === "weekly" ||
      candidate.frequency === "monthly" ||
      candidate.frequency === "yearly") &&
    typeof candidate.nextRunDate === "string" &&
    ISO_DATE_REGEX.test(candidate.nextRunDate) &&
    typeof candidate.isActive === "boolean"
  );
}

export function loadRecurringRules(userId: string): RecurringRule[] {
  if (!userId || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidStoredRule);
  } catch {
    return [];
  }
}

export function saveRecurringRules(
  userId: string,
  rules: RecurringRule[],
): void {
  if (!userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(rules));
  } catch {
    // Ignore quota or storage errors in restricted environments.
  }
}

export function createRecurringRule(
  userId: string,
  values: RecurringRuleFormValues,
): RecurringRule {
  const now = new Date().toISOString();
  const isTransfer = values.kind === "transfer";
  const rule: RecurringRule = {
    id: generateRuleId(),
    userId,
    name: values.name.trim(),
    kind: values.kind,
    amount: Math.round(values.amount),
    accountId: values.accountId,
    toAccountId: isTransfer ? (values.toAccountId?.trim() || null) : null,
    categoryId: isTransfer ? null : (values.categoryId?.trim() || null),
    notes: values.notes?.trim() ? values.notes.trim() : null,
    frequency: values.frequency,
    nextRunDate: values.nextRunDate,
    endDate: values.endDate?.trim() ? values.endDate.trim() : null,
    isActive: true,
    lastGeneratedDate: null,
    createdAt: now,
    updatedAt: now,
  };

  const existing = loadRecurringRules(userId);
  saveRecurringRules(userId, [rule, ...existing]);
  return rule;
}

export function updateRecurringRule(
  userId: string,
  ruleId: string,
  values: RecurringRuleFormValues,
): RecurringRule[] {
  const now = new Date().toISOString();
  const isTransfer = values.kind === "transfer";
  const existing = loadRecurringRules(userId);
  const updated = existing.map((rule) => {
    if (rule.id !== ruleId) return rule;
    const endDate = values.endDate?.trim() ? values.endDate.trim() : null;
    return {
      ...rule,
      name: values.name.trim(),
      kind: values.kind,
      amount: Math.round(values.amount),
      accountId: values.accountId,
      toAccountId: isTransfer ? (values.toAccountId?.trim() || null) : null,
      categoryId: isTransfer ? null : (values.categoryId?.trim() || null),
      notes: values.notes?.trim() ? values.notes.trim() : null,
      frequency: values.frequency,
      nextRunDate: values.nextRunDate,
      endDate,
      isActive: !endDate || values.nextRunDate <= endDate ? rule.isActive : false,
      updatedAt: now,
    };
  });
  saveRecurringRules(userId, updated);
  return updated;
}

export function toggleRecurringRuleActive(
  userId: string,
  ruleId: string,
): RecurringRule[] {
  const now = new Date().toISOString();
  const existing = loadRecurringRules(userId);
  const updated = existing.map((rule) =>
    rule.id === ruleId
      ? { ...rule, isActive: !rule.isActive, updatedAt: now }
      : rule,
  );
  saveRecurringRules(userId, updated);
  return updated;
}

export function deleteRecurringRule(
  userId: string,
  ruleId: string,
): RecurringRule[] {
  const existing = loadRecurringRules(userId);
  const updated = existing.filter((rule) => rule.id !== ruleId);
  saveRecurringRules(userId, updated);
  return updated;
}

export function buildTransactionSignature(input: {
  date: string;
  name: string;
  amount: number;
  accountId: string;
  kind: "expense" | "income" | "transfer";
}): string {
  return [
    input.date.trim(),
    input.name.trim().toLowerCase(),
    Math.round(input.amount),
    input.accountId.trim(),
    input.kind,
  ].join("|");
}

export async function postRecurringOccurrences(input: {
  userId: string;
  rules: RecurringRule[];
  targetRuleId?: string;
  referenceDate?: string;
  existingTransactions: DashboardTransaction[];
  accounts: LocalAccount[];
  categories: LocalCategory[];
}): Promise<PostRecurringResult> {
  const referenceDate = input.referenceDate ?? getTodayIsoDate();
  const accountIds = new Set(input.accounts.map((account) => account.id));
  const signatures = new Set(
    input.existingTransactions.map((tx) =>
      buildTransactionSignature({
        date: tx.date,
        name: tx.name,
        amount: tx.amount,
        accountId: tx.accountId,
        kind: tx.type,
      }),
    ),
  );

  const createdTransactions: DashboardTransaction[] = [];
  const updatedRules: RecurringRule[] = [];
  let createdCount = 0;
  let skippedDuplicateCount = 0;
  let skippedInvalidCount = 0;
  let syncStateLabel: string | null = null;
  const now = new Date().toISOString();

  for (const rule of input.rules) {
    const isTarget = input.targetRuleId ? rule.id === input.targetRuleId : true;
    if (!isTarget) {
      updatedRules.push(rule);
      continue;
    }

    let datesToPost: string[] = [];
    let nextRunDate = rule.nextRunDate;
    let isActiveAfter = rule.isActive;

    if (input.targetRuleId) {
      datesToPost = [rule.nextRunDate];
      nextRunDate = advanceRecurringDate(rule.nextRunDate, rule.frequency);
      isActiveAfter = !rule.endDate || nextRunDate <= rule.endDate;
    } else {
      const due = collectDueOccurrences(rule, referenceDate);
      datesToPost = due.dates;
      nextRunDate = due.nextRunDate;
      isActiveAfter = due.isActiveAfter;
    }

    if (datesToPost.length === 0) {
      updatedRules.push(rule);
      continue;
    }

    const hasValidSource = accountIds.has(rule.accountId);
    const hasValidTransferTarget =
      rule.kind !== "transfer" ||
      (Boolean(rule.toAccountId) &&
        rule.toAccountId !== rule.accountId &&
        accountIds.has(rule.toAccountId!));

    if (!hasValidSource || !hasValidTransferTarget) {
      skippedInvalidCount += datesToPost.length;
      updatedRules.push(rule);
      continue;
    }

    let lastGeneratedDate = rule.lastGeneratedDate;
    let ruleHadFailure = false;
    let processedCursor = rule.nextRunDate;

    for (const date of datesToPost) {
      const sig = buildTransactionSignature({
        date,
        name: rule.name,
        amount: rule.amount,
        accountId: rule.accountId,
        kind: rule.kind,
      });

      if (signatures.has(sig)) {
        skippedDuplicateCount += 1;
        processedCursor = advanceRecurringDate(date, rule.frequency);
        continue;
      }

      try {
        const result = await createFinanceTransaction(
          {
            kind: rule.kind,
            name: rule.name,
            amount: rule.amount,
            accountId: rule.accountId,
            toAccountId:
              rule.kind === "transfer" ? (rule.toAccountId ?? null) : null,
            categoryId:
              rule.kind === "transfer" ? null : (rule.categoryId ?? null),
            transactionDate: date,
            notes: rule.notes ?? null,
          },
          { accounts: input.accounts, categories: input.categories },
        );
        signatures.add(sig);
        createdTransactions.push(result.transaction);
        syncStateLabel = result.syncStateLabel;
        createdCount += 1;
        lastGeneratedDate = date;
        processedCursor = advanceRecurringDate(date, rule.frequency);
      } catch {
        skippedInvalidCount += 1;
        ruleHadFailure = true;
        break;
      }
    }

    const finalNextRunDate = ruleHadFailure ? processedCursor : nextRunDate;
    const finalIsActive = ruleHadFailure
      ? !rule.endDate || finalNextRunDate <= rule.endDate
      : isActiveAfter;

    updatedRules.push({
      ...rule,
      nextRunDate: finalNextRunDate,
      lastGeneratedDate,
      isActive: finalIsActive,
      updatedAt: now,
    });
  }

  saveRecurringRules(input.userId, updatedRules);

  return {
    createdTransactions,
    updatedRules,
    createdCount,
    skippedDuplicateCount,
    skippedInvalidCount,
    syncStateLabel,
  };
}
