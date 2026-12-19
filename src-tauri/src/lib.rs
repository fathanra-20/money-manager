mod auth_keyring;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::Mutex;
use tauri::Manager;
use uuid::Uuid;

pub struct LocalDatabase {
    connection: Mutex<Connection>,
}

impl LocalDatabase {
    fn init_connection(connection: Connection) -> Result<Self, String> {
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
                    user_id text not null default '',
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

        // Upgrade existing pre-Phase-3 SQLite databases that lack sync_outbox.user_id.
        let has_user_id = {
            let mut stmt = connection
                .prepare("pragma table_info(sync_outbox)")
                .map_err(|error| error.to_string())?;
            let names = stmt
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|error| error.to_string())?;
            let mut found = false;
            for name in names {
                if name.map_err(|error| error.to_string())? == "user_id" {
                    found = true;
                    break;
                }
            }
            found
        };
        if !has_user_id {
            connection
                .execute(
                    "alter table sync_outbox add column user_id text not null default ''",
                    [],
                )
                .map_err(|error| error.to_string())?;
        }

        // Purge legacy unauthenticated outbox items ("local" / empty) so invalid
        // pre-Phase-3 rows (such as account_id="default-cash") cannot poison sync.
        connection
            .execute(
                "delete from sync_outbox where user_id = '' or user_id = 'local'",
                [],
            )
            .map_err(|error| error.to_string())?;

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn open(path: &std::path::Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let connection = Connection::open(path).map_err(|error| error.to_string())?;
        Self::init_connection(connection)
    }

    #[cfg(test)]
    fn open_in_memory() -> Result<Self, String> {
        let connection = Connection::open_in_memory().map_err(|error| error.to_string())?;
        Self::init_connection(connection)
    }

    pub fn ensure_default_account_for_user(&self, user_id: &str) -> Result<Account, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;

        let existing = connection
            .query_row(
                "select id, user_id, name, type, opening_balance, currency, sync_version,
                        deleted_at, created_at, updated_at
                 from accounts
                 where user_id = ?1 and deleted_at is null
                 order by created_at asc
                 limit 1",
                params![canonical_user_id],
                row_to_account,
            )
            .optional()
            .map_err(|error| error.to_string())?;

        if let Some(account) = existing {
            return Ok(account);
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let account = Account {
            id: Uuid::new_v4().to_string(),
            user_id: canonical_user_id.clone(),
            name: "Dompet Tunai".to_string(),
            account_type: "cash".to_string(),
            opening_balance: 0,
            currency: "IDR".to_string(),
            sync_version: 1,
            deleted_at: None,
            created_at: now_dt,
            updated_at: now_dt,
        };

        connection
            .execute(
                "insert into accounts (
                    id, user_id, name, type, opening_balance, currency, sync_version,
                    deleted_at, created_at, updated_at
                 ) values (?1, ?2, ?3, ?4, ?5, ?6, 1, null, ?7, ?7)",
                params![
                    account.id,
                    account.user_id,
                    account.name,
                    account.account_type,
                    account.opening_balance,
                    account.currency,
                    now,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&account).map_err(|error| error.to_string())?;
        connection
            .execute(
                "insert into sync_outbox (
                    id, user_id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
                 ) values (?1, ?2, 'account', ?3, 'upsert', ?4, 0, null, ?5)",
                params![
                    Uuid::new_v4().to_string(),
                    canonical_user_id,
                    account.id,
                    payload,
                    now
                ],
            )
            .map_err(|error| error.to_string())?;

        Ok(account)
    }

    pub fn list_accounts_for_user(&self, user_id: &str) -> Result<Vec<Account>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut statement = connection
            .prepare(
                "select id, user_id, name, type, opening_balance, currency, sync_version,
                        deleted_at, created_at, updated_at
                 from accounts
                 where user_id = ?1 and deleted_at is null
                 order by created_at asc",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![canonical_user_id], row_to_account)
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())
    }

    pub fn upsert_remote_accounts_for_user(
        &self,
        user_id: &str,
        accounts: Vec<RemoteAccountPayload>,
    ) -> Result<usize, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut applied = 0usize;

        for remote in accounts {
            let Ok(remote_user_id) = validate_user_id(&remote.user_id) else {
                continue;
            };
            if remote_user_id != canonical_user_id {
                continue;
            }
            let Ok(account_id) = validate_entity_uuid(&remote.id, "account_id") else {
                continue;
            };

            let local_meta = connection
                .query_row(
                    "select sync_version, updated_at from accounts where id = ?1",
                    params![account_id],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(|error| error.to_string())?;

            let should_apply = match local_meta {
                None => true,
                Some((local_version, local_updated_at)) => {
                    choose_sync_winner(
                        local_version,
                        &local_updated_at,
                        remote.sync_version,
                        &remote.updated_at,
                    ) == "remote"
                }
            };

            if !should_apply {
                continue;
            }

            connection
                .execute(
                    "insert into accounts (
                        id, user_id, name, type, opening_balance, currency, sync_version,
                        deleted_at, created_at, updated_at
                     ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                     on conflict(id) do update set
                        user_id = excluded.user_id,
                        name = excluded.name,
                        type = excluded.type,
                        opening_balance = excluded.opening_balance,
                        currency = excluded.currency,
                        sync_version = excluded.sync_version,
                        deleted_at = excluded.deleted_at,
                        updated_at = excluded.updated_at",
                    params![
                        account_id,
                        canonical_user_id,
                        remote.name,
                        remote.account_type,
                        remote.opening_balance,
                        remote.currency,
                        remote.sync_version,
                        remote.deleted_at,
                        remote.created_at,
                        remote.updated_at,
                    ],
                )
                .map_err(|error| error.to_string())?;
            applied += 1;
        }

        Ok(applied)
    }

    pub fn upsert_remote_transactions_for_user(
        &self,
        user_id: &str,
        transactions: Vec<RemoteTransactionPayload>,
    ) -> Result<usize, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut applied = 0usize;

        for remote in transactions {
            let Ok(remote_user_id) = validate_user_id(&remote.user_id) else {
                continue;
            };
            if remote_user_id != canonical_user_id {
                continue;
            }
            let Ok(tx_id) = validate_entity_uuid(&remote.id, "transaction_id") else {
                continue;
            };
            let Ok(account_id) = validate_entity_uuid(&remote.account_id, "account_id") else {
                continue;
            };
            let category_id = match remote.category_id.as_deref() {
                Some(raw) => Some(validate_entity_uuid(raw, "category_id")?),
                None => None,
            };

            let local_meta = connection
                .query_row(
                    "select sync_version, updated_at from transactions where id = ?1",
                    params![tx_id],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(|error| error.to_string())?;

            let should_apply = match local_meta {
                None => true,
                Some((local_version, local_updated_at)) => {
                    choose_sync_winner(
                        local_version,
                        &local_updated_at,
                        remote.sync_version,
                        &remote.updated_at,
                    ) == "remote"
                }
            };

            if !should_apply {
                continue;
            }

            connection
                .execute(
                    "insert into transactions (
                        id, user_id, account_id, category_id, name, amount, kind,
                        transaction_date, notes, sync_version, deleted_at, conflict_state,
                        created_at, updated_at
                     ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                     on conflict(id) do update set
                        user_id = excluded.user_id,
                        account_id = excluded.account_id,
                        category_id = excluded.category_id,
                        name = excluded.name,
                        amount = excluded.amount,
                        kind = excluded.kind,
                        transaction_date = excluded.transaction_date,
                        notes = excluded.notes,
                        sync_version = excluded.sync_version,
                        deleted_at = excluded.deleted_at,
                        conflict_state = excluded.conflict_state,
                        updated_at = excluded.updated_at",
                    params![
                        tx_id,
                        canonical_user_id,
                        account_id,
                        category_id,
                        remote.name,
                        remote.amount,
                        remote.kind,
                        remote.transaction_date,
                        remote.notes,
                        remote.sync_version,
                        remote.deleted_at,
                        remote.conflict_state.unwrap_or_else(|| "none".to_string()),
                        remote.created_at,
                        remote.updated_at,
                    ],
                )
                .map_err(|error| error.to_string())?;
            applied += 1;
        }

        Ok(applied)
    }

    pub fn create_transaction_for_user(
        &self,
        user_id: &str,
        input: CreateTransactionInput,
    ) -> Result<Transaction, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let account_id = validate_entity_uuid(&input.account_id, "account_id")?;
        let category_id = match input.category_id.as_deref() {
            Some(raw) if !raw.trim().is_empty() => Some(validate_entity_uuid(raw, "category_id")?),
            _ => None,
        };

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let account_exists: i64 = connection
            .query_row(
                "select count(*) from accounts
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![account_id, canonical_user_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;

        if account_exists == 0 {
            return Err("Rekening tidak ditemukan untuk pengguna aktif".to_string());
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let transaction = Transaction {
            id: Uuid::new_v4().to_string(),
            user_id: canonical_user_id.clone(),
            account_id,
            category_id,
            name: input.name,
            amount: input.amount,
            kind: input.kind,
            transaction_date: input.transaction_date,
            notes: input.notes,
            sync_version: 1,
            deleted_at: None,
            conflict_state: "none".to_string(),
            created_at: now_dt,
            updated_at: now_dt,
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
                    id, user_id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
                 ) values (?1, ?2, 'transaction', ?3, 'upsert', ?4, 0, null, ?5)",
                params![
                    Uuid::new_v4().to_string(),
                    canonical_user_id,
                    transaction.id,
                    payload,
                    now
                ],
            )
            .map_err(|error| error.to_string())?;

        Ok(transaction)
    }

    pub fn list_transactions_for_user(&self, user_id: &str) -> Result<Vec<Transaction>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut statement = connection
            .prepare(
                "select id, user_id, account_id, category_id, name, amount, kind,
                        transaction_date, notes, sync_version, deleted_at, conflict_state,
                        created_at, updated_at
                 from transactions
                 where user_id = ?1 and deleted_at is null
                 order by transaction_date desc, created_at desc",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![canonical_user_id], row_to_transaction)
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())
    }

    pub fn list_pending_sync_for_user(&self, user_id: &str) -> Result<Vec<SyncOutboxItem>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut statement = connection
            .prepare(
                "select id, user_id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
                 from sync_outbox
                 where user_id = ?1
                 order by case entity_type when 'account' then 0 when 'category' then 1 else 2 end, created_at asc",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![canonical_user_id], |row| {
                Ok(SyncOutboxItem {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    entity_type: row.get(2)?,
                    entity_id: row.get(3)?,
                    operation: row.get(4)?,
                    payload: row.get(5)?,
                    attempts: row.get(6)?,
                    last_error: row.get(7)?,
                    created_at: row.get(8)?,
                })
            })
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())
    }

    pub fn complete_sync_item_for_user(&self, user_id: &str, outbox_id: &str) -> Result<(), String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        connection
            .execute(
                "delete from sync_outbox where id = ?1 and user_id = ?2",
                params![outbox_id, canonical_user_id],
            )
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn record_sync_error_for_user(
        &self,
        user_id: &str,
        outbox_id: &str,
        error_msg: &str,
    ) -> Result<(), String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        connection
            .execute(
                "update sync_outbox
                 set attempts = attempts + 1, last_error = ?1
                 where id = ?2 and user_id = ?3",
                params![error_msg, outbox_id, canonical_user_id],
            )
            .map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn get_sync_status_for_user(&self, user_id: &str) -> Result<SyncStatus, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let pending: i64 = connection
            .query_row(
                "select count(*) from sync_outbox where user_id = ?1",
                params![canonical_user_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        let conflicts: i64 = connection
            .query_row(
                "select count(*) from transactions where user_id = ?1 and conflict_state = 'pending'",
                params![canonical_user_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        Ok(SyncStatus { pending, conflicts })
    }
}

fn validate_user_id(user_id: &str) -> Result<String, String> {
    Uuid::parse_str(user_id.trim())
        .map(|uuid| uuid.hyphenated().to_string())
        .map_err(|_| "user_id tidak valid: pengguna harus terautentikasi.".to_string())
}

fn validate_entity_uuid(id: &str, label: &str) -> Result<String, String> {
    Uuid::parse_str(id.trim())
        .map(|uuid| uuid.hyphenated().to_string())
        .map_err(|_| format!("{label} harus berupa UUID yang valid."))
}

fn row_to_account(row: &rusqlite::Row<'_>) -> rusqlite::Result<Account> {
    let created_at: String = row.get(8)?;
    let updated_at: String = row.get(9)?;
    Ok(Account {
        id: row.get(0)?,
        user_id: row.get(1)?,
        name: row.get(2)?,
        account_type: row.get(3)?,
        opening_balance: row.get(4)?,
        currency: row.get(5)?,
        sync_version: row.get(6)?,
        deleted_at: row.get(7)?,
        created_at: DateTime::parse_from_rfc3339(&created_at)
            .map(|value| value.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now()),
        updated_at: DateTime::parse_from_rfc3339(&updated_at)
            .map(|value| value.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now()),
    })
}

fn row_to_transaction(row: &rusqlite::Row<'_>) -> rusqlite::Result<Transaction> {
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    pub user_id: String,
    pub name: String,
    #[serde(rename = "type", alias = "account_type")]
    pub account_type: String,
    pub opening_balance: i64,
    pub currency: String,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RemoteAccountPayload {
    pub id: String,
    pub user_id: String,
    pub name: String,
    #[serde(rename = "type", alias = "account_type")]
    pub account_type: String,
    pub opening_balance: i64,
    pub currency: String,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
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

#[derive(Debug, Clone, Deserialize)]
pub struct RemoteTransactionPayload {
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
    pub conflict_state: Option<String>,
    pub created_at: String,
    pub updated_at: String,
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
    pub user_id: String,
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
    #[serde(alias = "account_id")]
    pub account_id: String,
    #[serde(alias = "category_id")]
    pub category_id: Option<String>,
    pub name: String,
    pub amount: i64,
    pub kind: String,
    #[serde(alias = "transaction_date")]
    pub transaction_date: String,
    pub notes: Option<String>,
}

#[tauri::command]
fn ping() -> String {
    "arca-local-store-ready".to_string()
}

#[tauri::command]
fn ensure_default_account(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Account, String> {
    state.ensure_default_account_for_user(&user_id)
}

#[tauri::command]
fn list_accounts(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<Account>, String> {
    state.list_accounts_for_user(&user_id)
}

#[tauri::command]
fn upsert_remote_accounts(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    accounts: Vec<RemoteAccountPayload>,
) -> Result<usize, String> {
    state.upsert_remote_accounts_for_user(&user_id, accounts)
}

#[tauri::command]
fn upsert_remote_transactions(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    transactions: Vec<RemoteTransactionPayload>,
) -> Result<usize, String> {
    state.upsert_remote_transactions_for_user(&user_id, transactions)
}

#[tauri::command]
fn create_transaction(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    input: CreateTransactionInput,
) -> Result<Transaction, String> {
    state.create_transaction_for_user(&user_id, input)
}

#[tauri::command]
fn list_transactions(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<Transaction>, String> {
    state.list_transactions_for_user(&user_id)
}

#[tauri::command]
fn list_pending_sync(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<SyncOutboxItem>, String> {
    state.list_pending_sync_for_user(&user_id)
}

#[tauri::command]
fn complete_sync_item(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    outbox_id: String,
) -> Result<(), String> {
    state.complete_sync_item_for_user(&user_id, &outbox_id)
}

#[tauri::command]
fn record_sync_error(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    outbox_id: String,
    error: String,
) -> Result<(), String> {
    state.record_sync_error_for_user(&user_id, &outbox_id, &error)
}

#[tauri::command]
fn get_sync_status(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<SyncStatus, String> {
    state.get_sync_status_for_user(&user_id)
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
            auth_keyring::auth_get_session_item,
            auth_keyring::auth_set_session_item,
            auth_keyring::auth_remove_session_item,
            ensure_default_account,
            list_accounts,
            upsert_remote_accounts,
            upsert_remote_transactions,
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
    use super::*;

    fn user_a() -> &'static str {
        "11111111-1111-4111-8111-111111111111"
    }

    fn user_b() -> &'static str {
        "22222222-2222-4222-8222-222222222222"
    }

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

    #[test]
    fn ensure_default_account_rejects_local_and_is_idempotent_for_uuid() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        assert!(db.ensure_default_account_for_user("local").is_err());

        let first = db.ensure_default_account_for_user(user_a()).expect("create");
        let second = db.ensure_default_account_for_user(user_a()).expect("reuse");
        assert_eq!(first.id, second.id);
        assert!(Uuid::parse_str(&first.id).is_ok());

        let outbox = db.list_pending_sync_for_user(user_a()).expect("outbox");
        assert_eq!(outbox.len(), 1);
        assert_eq!(outbox[0].entity_type, "account");
        assert_eq!(outbox[0].entity_id, first.id);
    }

    #[test]
    fn create_transaction_validates_user_and_account_and_orders_outbox() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let account_a = db.ensure_default_account_for_user(user_a()).expect("acct a");
        let _account_b = db.ensure_default_account_for_user(user_b()).expect("acct b");

        // Reject legacy non-UUID user_id.
        assert!(
            db.create_transaction_for_user(
                "local",
                CreateTransactionInput {
                    account_id: account_a.id.clone(),
                    category_id: None,
                    name: "Bad user".to_string(),
                    amount: 1000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: None,
                },
            )
            .is_err()
        );

        // Reject legacy non-UUID account_id.
        assert!(
            db.create_transaction_for_user(
                user_a(),
                CreateTransactionInput {
                    account_id: "default-cash".to_string(),
                    category_id: None,
                    name: "Bad account".to_string(),
                    amount: 1000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: None,
                },
            )
            .is_err()
        );

        // Reject user B referencing user A's account.
        assert!(
            db.create_transaction_for_user(
                user_b(),
                CreateTransactionInput {
                    account_id: account_a.id.clone(),
                    category_id: None,
                    name: "Cross user".to_string(),
                    amount: 1000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: None,
                },
            )
            .is_err()
        );

        // Succeeds for valid owner & account.
        let tx = db
            .create_transaction_for_user(
                user_a(),
                CreateTransactionInput {
                    account_id: account_a.id.clone(),
                    category_id: None,
                    name: "Makan siang".to_string(),
                    amount: 45000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: Some("Makan & minum".to_string()),
                },
            )
            .expect("create tx");

        assert_eq!(tx.user_id, user_a());
        assert_eq!(db.list_transactions_for_user(user_a()).unwrap().len(), 1);
        assert_eq!(db.list_transactions_for_user(user_b()).unwrap().len(), 0);

        let outbox_a = db.list_pending_sync_for_user(user_a()).unwrap();
        assert_eq!(outbox_a.len(), 2);
        assert_eq!(outbox_a[0].entity_type, "account");
        assert_eq!(outbox_a[1].entity_type, "transaction");

        let outbox_b = db.list_pending_sync_for_user(user_b()).unwrap();
        assert_eq!(outbox_b.len(), 1);
        assert_eq!(outbox_b[0].entity_type, "account");

        assert_eq!(db.get_sync_status_for_user(user_a()).unwrap().pending, 2);
        assert_eq!(db.get_sync_status_for_user(user_b()).unwrap().pending, 1);
    }
}
