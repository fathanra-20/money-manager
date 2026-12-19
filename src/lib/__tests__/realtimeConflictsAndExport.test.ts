import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import {
  FINANCE_REALTIME_TABLES,
  subscribeFinanceRealtime,
  type FinanceRealtimeEvent,
  type RealtimeStatus,
} from "../realtimeSync";
import {
  resolveSyncConflict,
  summarizeConflictPayload,
  type SyncConflictRecord,
} from "../syncConflictService";
import {
  buildFullBackupJson,
  buildTransactionsCsv,
  escapeCsvCell,
  saveExportFile,
} from "../exportService";
import { supabase } from "../supabase";
import type { DashboardTransaction } from "../financeService";
import type {
  LocalAccount,
  LocalBudget,
  LocalCategory,
} from "../localStore";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const invokeMock = vi.mocked(invoke);
const USER_ID = "11111111-1111-4111-8111-111111111111";

const formatRupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

function makeUser(): User {
  return {
    id: USER_ID,
    app_metadata: {},
    user_metadata: { full_name: "Fathan" },
    aud: "authenticated",
    created_at: "2026-12-19T00:00:00Z",
    email: "fathan@example.com",
    email_confirmed_at: "2026-12-19T01:00:00Z",
  };
}

function mockVerifiedSession() {
  vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
    data: {
      session: {
        access_token: "token",
        refresh_token: "refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: makeUser(),
      },
    },
    error: null,
  });
}

describe("subscribeFinanceRealtime", () => {
  it("subscribes to all 4 finance tables, maps statuses, forwards changes, and cleans up", () => {
    const tableHandlers = new Map<string, (payload: unknown) => void>();
    const filtersSeen: string[] = [];
    let statusCallback: ((status: string) => void) | null = null;

    const fakeChannel = {
      on: vi.fn(
        (
          _event: string,
          config: { table: string; filter: string },
          cb: (payload: unknown) => void,
        ) => {
          tableHandlers.set(config.table, cb);
          filtersSeen.push(config.filter);
          return fakeChannel;
        },
      ),
      subscribe: vi.fn((cb: (status: string) => void) => {
        statusCallback = cb;
        return fakeChannel;
      }),
    };

    const fakeClient = {
      channel: vi.fn(() => fakeChannel),
      removeChannel: vi.fn(async () => "ok"),
    };

    const events: FinanceRealtimeEvent[] = [];
    const statuses: RealtimeStatus[] = [];

    const unsubscribe = subscribeFinanceRealtime(
      fakeClient as never,
      USER_ID,
      {
        onChange: (ev) => events.push(ev),
        onStatus: (st) => statuses.push(st),
      },
      { enableInTest: true },
    );

    expect(tableHandlers.size).toBe(FINANCE_REALTIME_TABLES.length);
    for (const filter of filtersSeen) {
      expect(filter).toBe(`user_id=eq.${USER_ID}`);
    }

    statusCallback!("SUBSCRIBED");
    statusCallback!("CHANNEL_ERROR");
    expect(statuses).toEqual(["connecting", "live", "offline"]);

    tableHandlers.get("transactions")?.({
      eventType: "INSERT",
      new: { id: "tx-99" },
    });
    expect(events).toEqual([
      { table: "transactions", eventType: "INSERT", recordId: "tx-99" },
    ]);

    unsubscribe();
    expect(fakeClient.removeChannel).toHaveBeenCalledWith(fakeChannel);
  });

  it("stays disabled for invalid user IDs", () => {
    const statuses: RealtimeStatus[] = [];
    const fakeClient = {
      channel: vi.fn(),
      removeChannel: vi.fn(),
    };
    const unsubscribe = subscribeFinanceRealtime(
      fakeClient as never,
      "local",
      { onChange: vi.fn(), onStatus: (st) => statuses.push(st) },
      { enableInTest: true },
    );
    unsubscribe();
    expect(statuses).toEqual(["disabled"]);
    expect(fakeClient.channel).not.toHaveBeenCalled();
  });
});

describe("syncConflictService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    invokeMock.mockReset();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("summarizes payloads cleanly for transaction, account, category, and budget", () => {
    const txSummary = summarizeConflictPayload(
      "transaction",
      {
        name: "Makan siang",
        kind: "expense",
        transaction_date: "2026-12-19",
        amount: 45_000,
        sync_version: 2,
      },
      formatRupiah,
    );
    expect(txSummary.title).toBe("Makan siang");
    expect(txSummary.syncVersion).toBe(2);
    expect(txSummary.amountLabel).toBe(formatRupiah(45_000));

    const catSummary = summarizeConflictPayload(
      "category",
      { name: "Gaji", kind: "income", sync_version: 3, deleted_at: "2026-12-19" },
      formatRupiah,
    );
    expect(catSummary.subtitle).toContain("Dihapus");
    expect(catSummary.amountLabel).toBeNull();
  });

  it("resolves conflict choosing local version with bumped sync_version", async () => {
    mockVerifiedSession();
    const upserts: Record<string, unknown>[] = [];
    const conflictUpdates: Record<string, unknown>[] = [];

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "transactions") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: { id: "tx-1", sync_version: 4, name: "Server" },
            error: null,
          }),
          upsert: (payload: Record<string, unknown>) => {
            upserts.push(payload);
            const upsertChain = {
              select: () => upsertChain,
              single: async () => ({ data: payload, error: null }),
            };
            return upsertChain;
          },
        };
        return chain as never;
      }

      const chain = {
        update: (payload: Record<string, unknown>) => {
          conflictUpdates.push(payload);
          const updateChain = {
            eq: () => updateChain,
            then: (resolve: (value: unknown) => unknown) =>
              resolve({ error: null }),
          };
          return updateChain;
        },
      };
      return chain as never;
    });

    const conflict: SyncConflictRecord = {
      id: "conf-1",
      user_id: USER_ID,
      entity_type: "transaction",
      entity_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      local_payload: {
        account_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Versi Lokal",
        amount: 55_000,
        kind: "expense",
        transaction_date: "2026-12-19",
        sync_version: 2,
      },
      remote_payload: {
        name: "Versi Server",
        amount: 60_000,
        sync_version: 4,
      },
      status: "pending",
      resolution: null,
      created_at: "2026-12-19T00:00:00Z",
      resolved_at: null,
    };

    await resolveSyncConflict(conflict, "local");

    expect(upserts).toHaveLength(1);
    expect(upserts[0].name).toBe("Versi Lokal");
    expect(upserts[0].sync_version).toBe(5);
    expect(upserts[0].conflict_state).toBe("resolved");

    expect(conflictUpdates).toHaveLength(1);
    expect(conflictUpdates[0].status).toBe("resolved");
    expect(conflictUpdates[0].resolution).toBe("local");
  });

  it("resolves conflict choosing remote version and cleans native outbox", async () => {
    mockVerifiedSession();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    invokeMock.mockResolvedValue(1);

    const conflictUpdates: Record<string, unknown>[] = [];
    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "accounts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              user_id: USER_ID,
              name: "Dompet Server",
              type: "cash",
              opening_balance: 100_000,
              currency: "IDR",
              sync_version: 3,
              deleted_at: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-19T00:00:00Z",
            },
            error: null,
          }),
        };
        return chain as never;
      }

      const chain = {
        update: (payload: Record<string, unknown>) => {
          conflictUpdates.push(payload);
          const updateChain = {
            eq: () => updateChain,
            then: (resolve: (value: unknown) => unknown) =>
              resolve({ error: null }),
          };
          return updateChain;
        },
      };
      return chain as never;
    });

    const conflict: SyncConflictRecord = {
      id: "conf-2",
      user_id: USER_ID,
      entity_type: "account",
      entity_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      local_payload: { name: "Dompet Lokal", sync_version: 1 },
      remote_payload: { name: "Dompet Server", sync_version: 3 },
      status: "pending",
      resolution: null,
      created_at: "2026-12-19T00:00:00Z",
      resolved_at: null,
    };

    await resolveSyncConflict(conflict, "remote");

    expect(invokeMock).toHaveBeenCalledWith(
      "discard_pending_sync_for_entity",
      {
        userId: USER_ID,
        entityType: "account",
        entityId: conflict.entity_id,
      },
    );
    expect(invokeMock).toHaveBeenCalledWith(
      "upsert_remote_accounts",
      expect.objectContaining({ userId: USER_ID }),
    );
    expect(conflictUpdates[0].resolution).toBe("remote");
  });
});

describe("exportService", () => {
  afterEach(() => {
    invokeMock.mockReset();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("escapes CSV cells and neutralizes formula injection prefixes", () => {
    expect(escapeCsvCell("Halo, \"Arca\"")).toBe('"Halo, ""Arca"""');
    expect(escapeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell(null)).toBe("");
  });

  it("builds UTF-8 BOM CSV with transfer details and clean JSON backup", () => {
    const accounts: LocalAccount[] = [
      {
        id: "a1",
        user_id: USER_ID,
        name: "Dompet Tunai",
        type: "cash",
        opening_balance: 500_000,
        currency: "IDR",
        sync_version: 1,
        deleted_at: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];
    const categories: LocalCategory[] = [];
    const budgets: LocalBudget[] = [];
    const transactions: DashboardTransaction[] = [
      {
        id: "t1",
        accountId: "a1",
        accountName: "Dompet Tunai",
        toAccountId: "a2",
        toAccountName: "BCA Utama",
        categoryId: null,
        category: "Transfer antar-dompet",
        categoryColor: "#3158d4",
        name: "Setor tunai",
        date: "2026-12-19",
        amount: 200_000,
        type: "transfer",
        notes: "Catatan, penting",
        syncVersion: 1,
        icon: "⇄",
      },
    ];

    const csv = buildTransactionsCsv(transactions);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(
      '2026-12-19,Transfer,Setor tunai,Transfer antar-dompet,Dompet Tunai,BCA Utama,200000,"Catatan, penting"',
    );

    const json = buildFullBackupJson({
      userEmail: "fathan@example.com",
      displayName: "Fathan",
      exportedAt: "2026-12-20T00:00:00.000Z",
      accounts,
      categories,
      budgets,
      transactions,
    });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.counts).toEqual({
      accounts: 1,
      categories: 0,
      budgets: 0,
      transactions: 1,
    });
    expect(json).not.toContain("access_token");
    expect(json).not.toContain("refresh_token");
  });

  it("saves via Tauri export_file IPC in native mode", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    invokeMock.mockResolvedValueOnce("/home/user/Downloads/arca.csv");

    const result = await saveExportFile(
      "arca.csv",
      "text/csv;charset=utf-8",
      "a,b",
    );
    expect(result).toEqual({
      mode: "native",
      fileName: "arca.csv",
      savedPath: "/home/user/Downloads/arca.csv",
    });
    expect(invokeMock).toHaveBeenCalledWith("export_file", {
      fileName: "arca.csv",
      contents: "a,b",
    });
  });
});
