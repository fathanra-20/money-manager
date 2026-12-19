import { supabase } from "./supabase";
import {
  applyRemoteRowsLocally,
  discardPendingSyncForEntity,
  isNativeApp,
  REMOTE_ROW_SELECTS,
  SYNC_ENTITY_TABLES,
  type SyncEntityType,
} from "./localStore";
import { requireVerifiedSessionUser } from "./financeService";

export type SyncConflictResolution = "local" | "remote";

export type SyncConflictRecord = {
  id: string;
  user_id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  local_payload: Record<string, unknown>;
  remote_payload: Record<string, unknown>;
  status: "pending" | "resolved";
  resolution: "local" | "remote" | "merged" | null;
  created_at: string;
  resolved_at: string | null;
};

export type ConflictPayloadSummary = {
  title: string;
  subtitle: string;
  amountLabel: string | null;
  syncVersion: number;
  isDeleted: boolean;
  updatedAt: string | null;
};

const CONFLICT_SELECT =
  "id, user_id, entity_type, entity_id, local_payload, remote_payload, status, resolution, created_at, resolved_at";

const ENTITY_LABELS: Record<SyncEntityType, string> = {
  account: "Dompet",
  category: "Kategori",
  transaction: "Transaksi",
  budget: "Anggaran",
};

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  cash: "Tunai",
  bank: "Rekening Bank",
  card: "Kartu",
  investment: "Investasi",
  other: "Lainnya",
};

const PERIOD_LABELS: Record<string, string> = {
  weekly: "Mingguan",
  monthly: "Bulanan",
  yearly: "Tahunan",
  custom: "Rentang khusus",
};

export function getConflictEntityLabel(entityType: SyncEntityType): string {
  return ENTITY_LABELS[entityType] ?? entityType;
}

function readString(
  payload: Record<string, unknown>,
  key: string,
  fallback = "",
): string {
  const value = payload[key];
  return typeof value === "string" ? value : fallback;
}

function readNumber(payload: Record<string, unknown>, key: string): number {
  const value = Number(payload[key]);
  return Number.isFinite(value) ? value : 0;
}

export function summarizeConflictPayload(
  entityType: SyncEntityType,
  payload: Record<string, unknown>,
  formatRupiah: (amount: number) => string,
): ConflictPayloadSummary {
  const title = readString(payload, "name").trim() || "Tanpa nama";
  const syncVersion = Math.max(1, readNumber(payload, "sync_version") || 1);
  const isDeleted = Boolean(payload.deleted_at);
  const updatedAt = readString(payload, "updated_at") || null;

  if (entityType === "account") {
    const rawType = readString(payload, "type") || readString(payload, "account_type");
    const typeLabel = ACCOUNT_TYPE_LABELS[rawType] ?? (rawType || "Dompet");
    return {
      title,
      subtitle: isDeleted ? `${typeLabel} · Dihapus` : typeLabel,
      amountLabel: formatRupiah(readNumber(payload, "opening_balance")),
      syncVersion,
      isDeleted,
      updatedAt,
    };
  }

  if (entityType === "category") {
    const kind = readString(payload, "kind");
    const kindLabel = kind === "income" ? "Pemasukan" : "Pengeluaran";
    return {
      title,
      subtitle: isDeleted ? `${kindLabel} · Dihapus` : kindLabel,
      amountLabel: null,
      syncVersion,
      isDeleted,
      updatedAt,
    };
  }

  if (entityType === "budget") {
    const period = readString(payload, "period_type");
    const periodLabel = PERIOD_LABELS[period] ?? (period || "Periode");
    return {
      title,
      subtitle: isDeleted ? `${periodLabel} · Dihapus` : periodLabel,
      amountLabel: formatRupiah(readNumber(payload, "amount")),
      syncVersion,
      isDeleted,
      updatedAt,
    };
  }

  const kind = readString(payload, "kind");
  const kindLabel =
    kind === "income"
      ? "Pemasukan"
      : kind === "transfer"
        ? "Transfer"
        : "Pengeluaran";
  const txDate = readString(payload, "transaction_date");
  const parts = [kindLabel, txDate].filter(Boolean);
  if (isDeleted) parts.push("Dihapus");

  return {
    title,
    subtitle: parts.join(" · "),
    amountLabel: formatRupiah(readNumber(payload, "amount")),
    syncVersion,
    isDeleted,
    updatedAt,
  };
}

export async function fetchPendingSyncConflictsForUser(
  userId: string,
): Promise<SyncConflictRecord[]> {
  const result = await supabase
    .from("sync_conflicts")
    .select(CONFLICT_SELECT)
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (result.error) throw result.error;
  return (result.data ?? []) as SyncConflictRecord[];
}

export async function listPendingSyncConflicts(): Promise<
  SyncConflictRecord[]
> {
  const user = await requireVerifiedSessionUser();
  return fetchPendingSyncConflictsForUser(user.id);
}

function buildWinningLocalRow(
  conflict: SyncConflictRecord,
  userId: string,
  nextVersion: number,
  nowIso: string,
): Record<string, unknown> {
  const p = conflict.local_payload;
  const deletedAt =
    typeof p.deleted_at === "string" && p.deleted_at.length > 0
      ? p.deleted_at
      : null;

  if (conflict.entity_type === "account") {
    return {
      id: conflict.entity_id,
      user_id: userId,
      name: readString(p, "name", "Dompet"),
      type: readString(p, "type") || readString(p, "account_type") || "cash",
      opening_balance: readNumber(p, "opening_balance"),
      currency: readString(p, "currency", "IDR"),
      sync_version: nextVersion,
      deleted_at: deletedAt,
      updated_at: nowIso,
    };
  }

  if (conflict.entity_type === "category") {
    return {
      id: conflict.entity_id,
      user_id: userId,
      name: readString(p, "name", "Kategori"),
      kind: readString(p, "kind") === "income" ? "income" : "expense",
      color: typeof p.color === "string" ? p.color : null,
      icon: typeof p.icon === "string" ? p.icon : null,
      sync_version: nextVersion,
      deleted_at: deletedAt,
      updated_at: nowIso,
    };
  }

  if (conflict.entity_type === "budget") {
    return {
      id: conflict.entity_id,
      user_id: userId,
      category_id: typeof p.category_id === "string" ? p.category_id : null,
      name: readString(p, "name", "Anggaran"),
      amount: Math.max(1, readNumber(p, "amount")),
      period_type: readString(p, "period_type", "monthly"),
      starts_at: readString(p, "starts_at", nowIso.slice(0, 10)),
      ends_at: typeof p.ends_at === "string" ? p.ends_at : null,
      sync_version: nextVersion,
      deleted_at: deletedAt,
      updated_at: nowIso,
    };
  }

  return {
    id: conflict.entity_id,
    user_id: userId,
    account_id: readString(p, "account_id"),
    category_id: typeof p.category_id === "string" ? p.category_id : null,
    name: readString(p, "name", "Transaksi"),
    amount: Math.max(0, readNumber(p, "amount")),
    kind: readString(p, "kind", "expense"),
    transaction_date: readString(p, "transaction_date", nowIso.slice(0, 10)),
    notes: typeof p.notes === "string" ? p.notes : null,
    sync_version: nextVersion,
    deleted_at: deletedAt,
    conflict_state: "resolved",
    updated_at: nowIso,
  };
}

export async function resolveSyncConflict(
  conflict: SyncConflictRecord,
  resolution: SyncConflictResolution,
): Promise<void> {
  const user = await requireVerifiedSessionUser();
  const nowIso = new Date().toISOString();
  const tableName = SYNC_ENTITY_TABLES[conflict.entity_type];
  const selectColumns = REMOTE_ROW_SELECTS[conflict.entity_type];

  const currentRemoteResult = await supabase
    .from(tableName)
    .select(selectColumns)
    .eq("id", conflict.entity_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (currentRemoteResult.error) throw currentRemoteResult.error;
  const currentRemote = currentRemoteResult.data as unknown as Record<
    string,
    unknown
  > | null;

  if (resolution === "local") {
    const localVer = Number(conflict.local_payload.sync_version ?? 1);
    const remoteVer = Number(
      currentRemote?.sync_version ?? conflict.remote_payload.sync_version ?? 1,
    );
    const nextVersion = Math.max(localVer, remoteVer) + 1;
    const upsertPayload = buildWinningLocalRow(
      conflict,
      user.id,
      nextVersion,
      nowIso,
    );

    const writeResult = await supabase
      .from(tableName)
      .upsert(upsertPayload, { onConflict: "id" })
      .select(selectColumns)
      .single();

    if (writeResult.error) throw writeResult.error;

    if (isNativeApp()) {
      await discardPendingSyncForEntity(
        user.id,
        conflict.entity_type,
        conflict.entity_id,
      );
      await applyRemoteRowsLocally(user.id, conflict.entity_type, [
        writeResult.data as unknown as Record<string, unknown>,
      ]);
    }
  } else {
    const winningRemote = currentRemote ?? conflict.remote_payload;
    if (isNativeApp()) {
      await discardPendingSyncForEntity(
        user.id,
        conflict.entity_type,
        conflict.entity_id,
      );
      if (winningRemote && typeof winningRemote.name === "string") {
        await applyRemoteRowsLocally(user.id, conflict.entity_type, [
          winningRemote,
        ]);
      }
    }
  }

  const resolveResult = await supabase
    .from("sync_conflicts")
    .update({
      status: "resolved",
      resolution,
      resolved_at: nowIso,
    })
    .eq("id", conflict.id)
    .eq("user_id", user.id);

  if (resolveResult.error) throw resolveResult.error;
}
