use chrono::{DateTime, Utc};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::Mutex;
use tauri::Manager;
use uuid::Uuid;

pub struct LocalDatabase {
    connection: Mutex<Connection>,
}

impl LocalDatabase {
    fn open(path: &std::path::Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let connection = Connection::open(path).map_err(|error| error.to_string())?;
        connection
            .execute_batch(
                "
                create table if not exists accounts (
                    id text primary key,
                    user_id text not null,
                    name text not null,
                    type text not null,
                    opening_balance integer not null default 0,
                    currency text not null default 'IDR',
                    sync_version integer not null default 1,
                    deleted_at text,
                    created_at text not null,
                    updated_at text not null
                );
                create table if not exists categories (
                    id text primary key,
                    user_id text not null,
                    name text not null,
                    kind text not null,
                    color text,
                    icon text,
                    sync_version integer not null default 1,
                    deleted_at text,
                    created_at text not null,
                    updated_at text not null
                );
                create table if not exists transactions (
                    id text primary key,
                    user_id text not null,
                    account_id text not null,
                    category_id text,
                    name text not null,
                    amount integer not null,
                    kind text not null,
                    transaction_date text not null,
                    notes text,
                    sync_version integer not null default 1,
                    deleted_at text,
                    conflict_state text not null default 'none',
                    created_at text not null,
                    updated_at text not null
                );
                create table if not exists budgets (
                    id text primary key,
                    user_id text not null,
                    category_id text,
                    name text not null,
                    amount integer not null,
                    period_type text not null,
                    starts_at text not null,
                    ends_at text,
                    sync_version integer not null default 1,
                    deleted_at text,
                    created_at text not null,
                    updated_at text not null
                );
                create table if not exists sync_outbox (
                    id text primary key,
                    entity_type text not null,
                    entity_id text not null,
                    operation text not null,
                    payload text not null,
                    attempts integer not null default 0,
                    last_error text,
                    created_at text not null
                );
                ",
            )
            .map_err(|error| error.to_string())?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub account_type: String,
    pub opening_balance: i64,
    pub currency: String,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Category {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub kind: String,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transaction {
    pub id: String,
    pub user_id: String,
    pub account_id: String,
    pub category_id: Option<String>,
    pub name: String,
    pub amount: i64,
    pub kind: String,
    pub transaction_date: String,
    pub notes: Option<String>,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub conflict_state: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Budget {
    pub id: String,
    pub user_id: String,
    pub category_id: Option<String>,
    pub name: String,
    pub amount: i64,
    pub period_type: String,
    pub starts_at: String,
    pub ends_at: Option<String>,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncOutboxItem {
    pub id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub operation: String,
    pub payload: String,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncStatus {
    pub pending: i64,
    pub conflicts: i64,
}

pub fn choose_sync_winner(
    local_version: i64,
    local_updated_at: &str,
    remote_version: i64,
    remote_updated_at: &str,
) -> &'static str {
    if remote_version > local_version {
        return "remote";
    }
    if local_version > remote_version {
        return "local";
    }

    match (
        DateTime::parse_from_rfc3339(local_updated_at),
        DateTime::parse_from_rfc3339(remote_updated_at),
    ) {
        (Ok(local), Ok(remote)) if local > remote => "local",
        (Ok(local), Ok(remote)) if remote > local => "remote",
        _ => "conflict",
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTransactionInput {
    pub account_id: String,
    pub category_id: Option<String>,
    pub name: String,
    pub amount: i64,
    pub kind: String,
    pub transaction_date: String,
    pub notes: Option<String>,
}

fn now_text() -> String {
    Utc::now().to_rfc3339()
}

#[tauri::command]
fn ping() -> String {
    "arca-local-store-ready".to_string()
}

#[tauri::command]
fn create_transaction(
    state: tauri::State<LocalDatabase>,
    input: CreateTransactionInput,
) -> Result<Transaction, String> {
    let connection = state.connection.lock().map_err(|error| error.to_string())?;
    let now = now_text();
    let transaction = Transaction {
        id: Uuid::new_v4().to_string(),
        user_id: "local".to_string(),
        account_id: input.account_id,
        category_id: input.category_id,
        name: input.name,
        amount: input.amount,
        kind: input.kind,
        transaction_date: input.transaction_date,
        notes: input.notes,
        sync_version: 1,
        deleted_at: None,
        conflict_state: "none".to_string(),
        created_at: Utc::now(),
        updated_at: Utc::now(),
    };
    connection
        .execute(
            "insert into transactions (
                id, user_id, account_id, category_id, name, amount, kind,
                transaction_date, notes, sync_version, deleted_at, conflict_state,
                created_at, updated_at
             ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, null, 'none', ?10, ?10)",
            params![
                transaction.id,
                transaction.user_id,
                transaction.account_id,
                transaction.category_id,
                transaction.name,
                transaction.amount,
                transaction.kind,
                transaction.transaction_date,
                transaction.notes,
                now,
            ],
        )
        .map_err(|error| error.to_string())?;
    let payload = serde_json::to_string(&transaction).map_err(|error| error.to_string())?;
    connection
        .execute(
            "insert into sync_outbox (
                id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
             ) values (?1, 'transaction', ?2, 'upsert', ?3, 0, null, ?4)",
            params![Uuid::new_v4().to_string(), transaction.id, payload, now],
        )
        .map_err(|error| error.to_string())?;
    Ok(transaction)
}

#[tauri::command]
fn list_transactions(state: tauri::State<LocalDatabase>) -> Result<Vec<Transaction>, String> {
    let connection = state.connection.lock().map_err(|error| error.to_string())?;
    let mut statement = connection
        .prepare(
            "select id, user_id, account_id, category_id, name, amount, kind,
                    transaction_date, notes, sync_version, deleted_at, conflict_state,
                    created_at, updated_at
             from transactions
             where deleted_at is null
             order by transaction_date desc, created_at desc",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            let created_at: String = row.get(12)?;
            let updated_at: String = row.get(13)?;
            Ok(Transaction {
                id: row.get(0)?,
                user_id: row.get(1)?,
                account_id: row.get(2)?,
                category_id: row.get(3)?,
                name: row.get(4)?,
                amount: row.get(5)?,
                kind: row.get(6)?,
                transaction_date: row.get(7)?,
                notes: row.get(8)?,
                sync_version: row.get(9)?,
                deleted_at: row.get(10)?,
                conflict_state: row.get(11)?,
                created_at: DateTime::parse_from_rfc3339(&created_at)
                    .map(|value| value.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                updated_at: DateTime::parse_from_rfc3339(&updated_at)
                    .map(|value| value.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_pending_sync(state: tauri::State<LocalDatabase>) -> Result<Vec<SyncOutboxItem>, String> {
    let connection = state.connection.lock().map_err(|error| error.to_string())?;
    let mut statement = connection
        .prepare(
            "select id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
             from sync_outbox
             order by created_at asc",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            Ok(SyncOutboxItem {
                id: row.get(0)?,
                entity_type: row.get(1)?,
                entity_id: row.get(2)?,
                operation: row.get(3)?,
                payload: row.get(4)?,
                attempts: row.get(5)?,
                last_error: row.get(6)?,
                created_at: row.get(7)?,
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn complete_sync_item(state: tauri::State<LocalDatabase>, outbox_id: String) -> Result<(), String> {
    let connection = state.connection.lock().map_err(|error| error.to_string())?;
    connection
        .execute("delete from sync_outbox where id = ?1", params![outbox_id])
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn record_sync_error(
    state: tauri::State<LocalDatabase>,
    outbox_id: String,
    error: String,
) -> Result<(), String> {
    let connection = state.connection.lock().map_err(|error| error.to_string())?;
    connection
        .execute(
            "update sync_outbox
             set attempts = attempts + 1, last_error = ?1
             where id = ?2",
            params![error, outbox_id],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_sync_status(state: tauri::State<LocalDatabase>) -> Result<SyncStatus, String> {
    let connection = state.connection.lock().map_err(|error| error.to_string())?;
    let pending: i64 = connection
        .query_row("select count(*) from sync_outbox", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    let conflicts: i64 = connection
        .query_row(
            "select count(*) from transactions where conflict_state = 'pending'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    Ok(SyncStatus { pending, conflicts })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|error| std::io::Error::new(std::io::ErrorKind::Other, error))?;
            let database = LocalDatabase::open(&app_data_dir.join("arca.sqlite"))
                .map_err(|error| std::io::Error::new(std::io::ErrorKind::Other, error))?;
            app.manage(database);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ping,
            create_transaction,
            list_transactions,
            list_pending_sync,
            complete_sync_item,
            record_sync_error,
            get_sync_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::choose_sync_winner;

    #[test]
    fn remote_higher_version_wins() {
        assert_eq!(
            choose_sync_winner(2, "2026-12-19T10:00:00Z", 3, "2026-12-19T09:00:00Z",),
            "remote",
        );
    }

    #[test]
    fn newer_timestamp_wins_at_equal_version() {
        assert_eq!(
            choose_sync_winner(2, "2026-12-19T10:00:00Z", 2, "2026-12-19T09:00:00Z",),
            "local",
        );
    }

    #[test]
    fn malformed_timestamp_becomes_manual_conflict() {
        assert_eq!(choose_sync_winner(2, "invalid", 2, "invalid"), "conflict",);
    }
}
