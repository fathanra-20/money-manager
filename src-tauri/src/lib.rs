mod auth_keyring;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;
use uuid::Uuid;

const STARTER_CATEGORIES: &[(&str, &str, &str)] = &[
    ("Makan & Minum", "expense", "#d8684c"),
    ("Transportasi", "expense", "#3158d4"),
    ("Belanja", "expense", "#d97706"),
    ("Tagihan & Utilitas", "expense", "#64748b"),
    ("Gaji", "income", "#2f8e69"),
    ("Bonus & Lainnya", "income", "#0891b2"),
];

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
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "account",
            &account.id,
            &payload,
            &now,
        )?;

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

    pub fn create_account_for_user(
        &self,
        user_id: &str,
        input: UpsertAccountInput,
    ) -> Result<Account, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let name = validate_non_empty(&input.name, "Nama dompet")?;
        let account_type = validate_account_type(&input.account_type)?;
        let currency = input
            .currency
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or("IDR")
            .to_uppercase();

        if input.opening_balance < 0 {
            return Err("Saldo awal tidak boleh negatif.".to_string());
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let account = Account {
            id: Uuid::new_v4().to_string(),
            user_id: canonical_user_id.clone(),
            name,
            account_type,
            opening_balance: input.opening_balance,
            currency,
            sync_version: 1,
            deleted_at: None,
            created_at: now_dt,
            updated_at: now_dt,
        };

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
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
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "account",
            &account.id,
            &payload,
            &now,
        )?;

        Ok(account)
    }

    pub fn update_account_for_user(
        &self,
        user_id: &str,
        account_id: &str,
        input: UpsertAccountInput,
    ) -> Result<Account, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_account_id = validate_entity_uuid(account_id, "account_id")?;
        let name = validate_non_empty(&input.name, "Nama dompet")?;
        let account_type = validate_account_type(&input.account_type)?;
        if input.opening_balance < 0 {
            return Err("Saldo awal tidak boleh negatif.".to_string());
        }

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let existing = connection
            .query_row(
                "select id, user_id, name, type, opening_balance, currency, sync_version,
                        deleted_at, created_at, updated_at
                 from accounts
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_account_id, canonical_user_id],
                row_to_account,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Dompet tidak ditemukan.".to_string())?;

        let currency = input
            .currency
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| value.to_uppercase())
            .unwrap_or(existing.currency.clone());

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let updated = Account {
            id: existing.id,
            user_id: existing.user_id,
            name,
            account_type,
            opening_balance: input.opening_balance,
            currency,
            sync_version: existing.sync_version + 1,
            deleted_at: None,
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update accounts
                 set name = ?1, type = ?2, opening_balance = ?3, currency = ?4,
                     sync_version = ?5, updated_at = ?6
                 where id = ?7 and user_id = ?8",
                params![
                    updated.name,
                    updated.account_type,
                    updated.opening_balance,
                    updated.currency,
                    updated.sync_version,
                    now,
                    updated.id,
                    canonical_user_id,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&updated).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "account",
            &updated.id,
            &payload,
            &now,
        )?;

        Ok(updated)
    }

    pub fn delete_account_for_user(&self, user_id: &str, account_id: &str) -> Result<(), String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_account_id = validate_entity_uuid(account_id, "account_id")?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;

        let existing = connection
            .query_row(
                "select id, user_id, name, type, opening_balance, currency, sync_version,
                        deleted_at, created_at, updated_at
                 from accounts
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_account_id, canonical_user_id],
                row_to_account,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Dompet tidak ditemukan.".to_string())?;

        let active_accounts: i64 = connection
            .query_row(
                "select count(*) from accounts where user_id = ?1 and deleted_at is null",
                params![canonical_user_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if active_accounts <= 1 {
            return Err("Minimal satu dompet aktif harus tetap tersedia.".to_string());
        }

        let linked_transactions: i64 = connection
            .query_row(
                "select count(*) from transactions
                 where user_id = ?1 and deleted_at is null
                   and (account_id = ?2 or notes like ?3)",
                params![
                    canonical_user_id,
                    canonical_account_id,
                    format!("[transfer:{canonical_account_id}]%")
                ],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if linked_transactions > 0 {
            return Err(
                "Dompet masih memiliki transaksi aktif. Pindahkan atau hapus transaksi terkait terlebih dahulu."
                    .to_string(),
            );
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let deleted = Account {
            id: existing.id,
            user_id: existing.user_id,
            name: existing.name,
            account_type: existing.account_type,
            opening_balance: existing.opening_balance,
            currency: existing.currency,
            sync_version: existing.sync_version + 1,
            deleted_at: Some(now.clone()),
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update accounts
                 set deleted_at = ?1, sync_version = ?2, updated_at = ?1
                 where id = ?3 and user_id = ?4",
                params![
                    now,
                    deleted.sync_version,
                    deleted.id,
                    canonical_user_id
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&deleted).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "account",
            &deleted.id,
            &payload,
            &now,
        )?;

        Ok(())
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

    pub fn ensure_default_categories_for_user(
        &self,
        user_id: &str,
    ) -> Result<Vec<Category>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        {
            let connection = self.connection.lock().map_err(|error| error.to_string())?;
            // Include soft-deleted rows so intentionally deleted starter categories are never re-seeded.
            let total_rows: i64 = connection
                .query_row(
                    "select count(*) from categories where user_id = ?1",
                    params![canonical_user_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;

            if total_rows == 0 {
                let now_dt = Utc::now();
                let now = now_dt.to_rfc3339();
                for &(name, kind, color) in STARTER_CATEGORIES {
                    let category = Category {
                        id: Uuid::new_v4().to_string(),
                        user_id: canonical_user_id.clone(),
                        name: name.to_string(),
                        kind: kind.to_string(),
                        color: Some(color.to_string()),
                        icon: None,
                        sync_version: 1,
                        deleted_at: None,
                        created_at: now_dt,
                        updated_at: now_dt,
                    };

                    connection
                        .execute(
                            "insert into categories (
                                id, user_id, name, kind, color, icon, sync_version,
                                deleted_at, created_at, updated_at
                             ) values (?1, ?2, ?3, ?4, ?5, ?6, 1, null, ?7, ?7)",
                            params![
                                category.id,
                                category.user_id,
                                category.name,
                                category.kind,
                                category.color,
                                category.icon,
                                now,
                            ],
                        )
                        .map_err(|error| error.to_string())?;

                    let payload =
                        serde_json::to_string(&category).map_err(|error| error.to_string())?;
                    enqueue_sync_upsert(
                        &connection,
                        &canonical_user_id,
                        "category",
                        &category.id,
                        &payload,
                        &now,
                    )?;
                }
            }
        }

        self.list_categories_for_user(&canonical_user_id)
    }

    pub fn list_categories_for_user(&self, user_id: &str) -> Result<Vec<Category>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut statement = connection
            .prepare(
                "select id, user_id, name, kind, color, icon, sync_version,
                        deleted_at, created_at, updated_at
                 from categories
                 where user_id = ?1 and deleted_at is null
                 order by kind asc, name asc",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![canonical_user_id], row_to_category)
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())
    }

    pub fn create_category_for_user(
        &self,
        user_id: &str,
        input: UpsertCategoryInput,
    ) -> Result<Category, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let name = validate_non_empty(&input.name, "Nama kategori")?;
        let kind = validate_category_kind(&input.kind)?;
        let color = input
            .color
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .or_else(|| Some("#3158d4".to_string()));
        let icon = input
            .icon
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let category = Category {
            id: Uuid::new_v4().to_string(),
            user_id: canonical_user_id.clone(),
            name,
            kind,
            color,
            icon,
            sync_version: 1,
            deleted_at: None,
            created_at: now_dt,
            updated_at: now_dt,
        };

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        connection
            .execute(
                "insert into categories (
                    id, user_id, name, kind, color, icon, sync_version,
                    deleted_at, created_at, updated_at
                 ) values (?1, ?2, ?3, ?4, ?5, ?6, 1, null, ?7, ?7)",
                params![
                    category.id,
                    category.user_id,
                    category.name,
                    category.kind,
                    category.color,
                    category.icon,
                    now,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&category).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "category",
            &category.id,
            &payload,
            &now,
        )?;

        Ok(category)
    }

    pub fn update_category_for_user(
        &self,
        user_id: &str,
        category_id: &str,
        input: UpsertCategoryInput,
    ) -> Result<Category, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_category_id = validate_entity_uuid(category_id, "category_id")?;
        let name = validate_non_empty(&input.name, "Nama kategori")?;
        let kind = validate_category_kind(&input.kind)?;

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let existing = connection
            .query_row(
                "select id, user_id, name, kind, color, icon, sync_version,
                        deleted_at, created_at, updated_at
                 from categories
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_category_id, canonical_user_id],
                row_to_category,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Kategori tidak ditemukan.".to_string())?;

        let color = input
            .color
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .or(existing.color);
        let icon = input
            .icon
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .or(existing.icon);

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let updated = Category {
            id: existing.id,
            user_id: existing.user_id,
            name,
            kind,
            color,
            icon,
            sync_version: existing.sync_version + 1,
            deleted_at: None,
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update categories
                 set name = ?1, kind = ?2, color = ?3, icon = ?4,
                     sync_version = ?5, updated_at = ?6
                 where id = ?7 and user_id = ?8",
                params![
                    updated.name,
                    updated.kind,
                    updated.color,
                    updated.icon,
                    updated.sync_version,
                    now,
                    updated.id,
                    canonical_user_id,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&updated).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "category",
            &updated.id,
            &payload,
            &now,
        )?;

        Ok(updated)
    }

    pub fn delete_category_for_user(
        &self,
        user_id: &str,
        category_id: &str,
    ) -> Result<(), String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_category_id = validate_entity_uuid(category_id, "category_id")?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;

        let existing = connection
            .query_row(
                "select id, user_id, name, kind, color, icon, sync_version,
                        deleted_at, created_at, updated_at
                 from categories
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_category_id, canonical_user_id],
                row_to_category,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Kategori tidak ditemukan.".to_string())?;

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let deleted = Category {
            id: existing.id,
            user_id: existing.user_id,
            name: existing.name,
            kind: existing.kind,
            color: existing.color,
            icon: existing.icon,
            sync_version: existing.sync_version + 1,
            deleted_at: Some(now.clone()),
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update categories
                 set deleted_at = ?1, sync_version = ?2, updated_at = ?1
                 where id = ?3 and user_id = ?4",
                params![
                    now,
                    deleted.sync_version,
                    deleted.id,
                    canonical_user_id
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&deleted).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "category",
            &deleted.id,
            &payload,
            &now,
        )?;

        Ok(())
    }

    pub fn upsert_remote_categories_for_user(
        &self,
        user_id: &str,
        categories: Vec<RemoteCategoryPayload>,
    ) -> Result<usize, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut applied = 0usize;

        for remote in categories {
            let Ok(remote_user_id) = validate_user_id(&remote.user_id) else {
                continue;
            };
            if remote_user_id != canonical_user_id {
                continue;
            }
            let Ok(category_id) = validate_entity_uuid(&remote.id, "category_id") else {
                continue;
            };

            let local_meta = connection
                .query_row(
                    "select sync_version, updated_at from categories where id = ?1",
                    params![category_id],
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
                    "insert into categories (
                        id, user_id, name, kind, color, icon, sync_version,
                        deleted_at, created_at, updated_at
                     ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                     on conflict(id) do update set
                        user_id = excluded.user_id,
                        name = excluded.name,
                        kind = excluded.kind,
                        color = excluded.color,
                        icon = excluded.icon,
                        sync_version = excluded.sync_version,
                        deleted_at = excluded.deleted_at,
                        updated_at = excluded.updated_at",
                    params![
                        category_id,
                        canonical_user_id,
                        remote.name,
                        remote.kind,
                        remote.color,
                        remote.icon,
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
        let name = validate_non_empty(&input.name, "Nama transaksi")?;
        let kind = validate_transaction_kind(&input.kind)?;
        if input.amount <= 0 {
            return Err("Jumlah transaksi harus lebih dari 0.".to_string());
        }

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

        if let Some(ref cat_id) = category_id {
            let category_exists: i64 = connection
                .query_row(
                    "select count(*) from categories
                     where id = ?1 and user_id = ?2 and deleted_at is null",
                    params![cat_id, canonical_user_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if category_exists == 0 {
                return Err("Kategori tidak ditemukan untuk pengguna aktif".to_string());
            }
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let transaction = Transaction {
            id: Uuid::new_v4().to_string(),
            user_id: canonical_user_id.clone(),
            account_id,
            category_id,
            name,
            amount: input.amount,
            kind,
            transaction_date: input.transaction_date,
            notes: normalize_optional_text(input.notes),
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
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "transaction",
            &transaction.id,
            &payload,
            &now,
        )?;

        Ok(transaction)
    }

    pub fn update_transaction_for_user(
        &self,
        user_id: &str,
        transaction_id: &str,
        input: CreateTransactionInput,
    ) -> Result<Transaction, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_tx_id = validate_entity_uuid(transaction_id, "transaction_id")?;
        let account_id = validate_entity_uuid(&input.account_id, "account_id")?;
        let category_id = match input.category_id.as_deref() {
            Some(raw) if !raw.trim().is_empty() => Some(validate_entity_uuid(raw, "category_id")?),
            _ => None,
        };
        let name = validate_non_empty(&input.name, "Nama transaksi")?;
        let kind = validate_transaction_kind(&input.kind)?;
        if input.amount <= 0 {
            return Err("Jumlah transaksi harus lebih dari 0.".to_string());
        }

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let existing = connection
            .query_row(
                "select id, user_id, account_id, category_id, name, amount, kind,
                        transaction_date, notes, sync_version, deleted_at, conflict_state,
                        created_at, updated_at
                 from transactions
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_tx_id, canonical_user_id],
                row_to_transaction,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Transaksi tidak ditemukan.".to_string())?;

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

        if let Some(ref cat_id) = category_id {
            let category_exists: i64 = connection
                .query_row(
                    "select count(*) from categories
                     where id = ?1 and user_id = ?2 and deleted_at is null",
                    params![cat_id, canonical_user_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if category_exists == 0 {
                return Err("Kategori tidak ditemukan untuk pengguna aktif".to_string());
            }
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let updated = Transaction {
            id: existing.id,
            user_id: existing.user_id,
            account_id,
            category_id,
            name,
            amount: input.amount,
            kind,
            transaction_date: input.transaction_date,
            notes: normalize_optional_text(input.notes),
            sync_version: existing.sync_version + 1,
            deleted_at: None,
            conflict_state: existing.conflict_state,
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update transactions
                 set account_id = ?1, category_id = ?2, name = ?3, amount = ?4, kind = ?5,
                     transaction_date = ?6, notes = ?7, sync_version = ?8, updated_at = ?9
                 where id = ?10 and user_id = ?11",
                params![
                    updated.account_id,
                    updated.category_id,
                    updated.name,
                    updated.amount,
                    updated.kind,
                    updated.transaction_date,
                    updated.notes,
                    updated.sync_version,
                    now,
                    updated.id,
                    canonical_user_id,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&updated).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "transaction",
            &updated.id,
            &payload,
            &now,
        )?;

        Ok(updated)
    }

    pub fn delete_transaction_for_user(
        &self,
        user_id: &str,
        transaction_id: &str,
    ) -> Result<(), String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_tx_id = validate_entity_uuid(transaction_id, "transaction_id")?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;

        let existing = connection
            .query_row(
                "select id, user_id, account_id, category_id, name, amount, kind,
                        transaction_date, notes, sync_version, deleted_at, conflict_state,
                        created_at, updated_at
                 from transactions
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_tx_id, canonical_user_id],
                row_to_transaction,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Transaksi tidak ditemukan.".to_string())?;

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let deleted = Transaction {
            id: existing.id,
            user_id: existing.user_id,
            account_id: existing.account_id,
            category_id: existing.category_id,
            name: existing.name,
            amount: existing.amount,
            kind: existing.kind,
            transaction_date: existing.transaction_date,
            notes: existing.notes,
            sync_version: existing.sync_version + 1,
            deleted_at: Some(now.clone()),
            conflict_state: existing.conflict_state,
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update transactions
                 set deleted_at = ?1, sync_version = ?2, updated_at = ?1
                 where id = ?3 and user_id = ?4",
                params![
                    now,
                    deleted.sync_version,
                    deleted.id,
                    canonical_user_id
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&deleted).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "transaction",
            &deleted.id,
            &payload,
            &now,
        )?;

        Ok(())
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

    pub fn list_budgets_for_user(&self, user_id: &str) -> Result<Vec<Budget>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut statement = connection
            .prepare(
                "select id, user_id, category_id, name, amount, period_type,
                        starts_at, ends_at, sync_version, deleted_at, created_at, updated_at
                 from budgets
                 where user_id = ?1 and deleted_at is null
                 order by created_at desc",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params![canonical_user_id], row_to_budget)
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())
    }

    pub fn create_budget_for_user(
        &self,
        user_id: &str,
        input: UpsertBudgetInput,
    ) -> Result<Budget, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let name = validate_non_empty(&input.name, "Nama anggaran")?;
        if input.amount <= 0 {
            return Err("Batas anggaran harus lebih dari 0.".to_string());
        }
        let period_type = validate_budget_period(&input.period_type)?;
        let starts_at = validate_non_empty(&input.starts_at, "Tanggal mulai")?;
        let ends_at = normalize_optional_text(input.ends_at);
        if period_type == "custom" && ends_at.is_none() {
            return Err("Tanggal selesai wajib diisi untuk periode khusus.".to_string());
        }
        if let Some(ref end) = ends_at {
            if end.as_str() < starts_at.as_str() {
                return Err("Tanggal selesai tidak boleh sebelum tanggal mulai.".to_string());
            }
        }
        let category_id = match input.category_id.as_deref() {
            Some(raw) if !raw.trim().is_empty() => Some(validate_entity_uuid(raw, "category_id")?),
            _ => None,
        };

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        if let Some(ref cat_id) = category_id {
            let category_exists: i64 = connection
                .query_row(
                    "select count(*) from categories
                     where id = ?1 and user_id = ?2 and deleted_at is null",
                    params![cat_id, canonical_user_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if category_exists == 0 {
                return Err("Kategori tidak ditemukan untuk pengguna aktif".to_string());
            }
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let budget = Budget {
            id: Uuid::new_v4().to_string(),
            user_id: canonical_user_id.clone(),
            category_id,
            name,
            amount: input.amount,
            period_type,
            starts_at,
            ends_at,
            sync_version: 1,
            deleted_at: None,
            created_at: now_dt,
            updated_at: now_dt,
        };

        connection
            .execute(
                "insert into budgets (
                    id, user_id, category_id, name, amount, period_type,
                    starts_at, ends_at, sync_version, deleted_at, created_at, updated_at
                 ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, null, ?9, ?9)",
                params![
                    budget.id,
                    budget.user_id,
                    budget.category_id,
                    budget.name,
                    budget.amount,
                    budget.period_type,
                    budget.starts_at,
                    budget.ends_at,
                    now,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&budget).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "budget",
            &budget.id,
            &payload,
            &now,
        )?;

        Ok(budget)
    }

    pub fn update_budget_for_user(
        &self,
        user_id: &str,
        budget_id: &str,
        input: UpsertBudgetInput,
    ) -> Result<Budget, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_budget_id = validate_entity_uuid(budget_id, "budget_id")?;
        let name = validate_non_empty(&input.name, "Nama anggaran")?;
        if input.amount <= 0 {
            return Err("Batas anggaran harus lebih dari 0.".to_string());
        }
        let period_type = validate_budget_period(&input.period_type)?;
        let starts_at = validate_non_empty(&input.starts_at, "Tanggal mulai")?;
        let ends_at = normalize_optional_text(input.ends_at);
        if period_type == "custom" && ends_at.is_none() {
            return Err("Tanggal selesai wajib diisi untuk periode khusus.".to_string());
        }
        if let Some(ref end) = ends_at {
            if end.as_str() < starts_at.as_str() {
                return Err("Tanggal selesai tidak boleh sebelum tanggal mulai.".to_string());
            }
        }
        let category_id = match input.category_id.as_deref() {
            Some(raw) if !raw.trim().is_empty() => Some(validate_entity_uuid(raw, "category_id")?),
            _ => None,
        };

        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let existing = connection
            .query_row(
                "select id, user_id, category_id, name, amount, period_type,
                        starts_at, ends_at, sync_version, deleted_at, created_at, updated_at
                 from budgets
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_budget_id, canonical_user_id],
                row_to_budget,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Anggaran tidak ditemukan.".to_string())?;

        if let Some(ref cat_id) = category_id {
            let category_exists: i64 = connection
                .query_row(
                    "select count(*) from categories
                     where id = ?1 and user_id = ?2 and deleted_at is null",
                    params![cat_id, canonical_user_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if category_exists == 0 {
                return Err("Kategori tidak ditemukan untuk pengguna aktif".to_string());
            }
        }

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let updated = Budget {
            id: existing.id,
            user_id: existing.user_id,
            category_id,
            name,
            amount: input.amount,
            period_type,
            starts_at,
            ends_at,
            sync_version: existing.sync_version + 1,
            deleted_at: None,
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update budgets
                 set category_id = ?1, name = ?2, amount = ?3, period_type = ?4,
                     starts_at = ?5, ends_at = ?6, sync_version = ?7, updated_at = ?8
                 where id = ?9 and user_id = ?10",
                params![
                    updated.category_id,
                    updated.name,
                    updated.amount,
                    updated.period_type,
                    updated.starts_at,
                    updated.ends_at,
                    updated.sync_version,
                    now,
                    updated.id,
                    canonical_user_id,
                ],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&updated).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "budget",
            &updated.id,
            &payload,
            &now,
        )?;

        Ok(updated)
    }

    pub fn delete_budget_for_user(&self, user_id: &str, budget_id: &str) -> Result<(), String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_budget_id = validate_entity_uuid(budget_id, "budget_id")?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;

        let existing = connection
            .query_row(
                "select id, user_id, category_id, name, amount, period_type,
                        starts_at, ends_at, sync_version, deleted_at, created_at, updated_at
                 from budgets
                 where id = ?1 and user_id = ?2 and deleted_at is null",
                params![canonical_budget_id, canonical_user_id],
                row_to_budget,
            )
            .optional()
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Anggaran tidak ditemukan.".to_string())?;

        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let deleted = Budget {
            id: existing.id,
            user_id: existing.user_id,
            category_id: existing.category_id,
            name: existing.name,
            amount: existing.amount,
            period_type: existing.period_type,
            starts_at: existing.starts_at,
            ends_at: existing.ends_at,
            sync_version: existing.sync_version + 1,
            deleted_at: Some(now.clone()),
            created_at: existing.created_at,
            updated_at: now_dt,
        };

        connection
            .execute(
                "update budgets
                 set deleted_at = ?1, sync_version = ?2, updated_at = ?1
                 where id = ?3 and user_id = ?4",
                params![now, deleted.sync_version, deleted.id, canonical_user_id],
            )
            .map_err(|error| error.to_string())?;

        let payload = serde_json::to_string(&deleted).map_err(|error| error.to_string())?;
        enqueue_sync_upsert(
            &connection,
            &canonical_user_id,
            "budget",
            &deleted.id,
            &payload,
            &now,
        )?;

        Ok(())
    }

    pub fn upsert_remote_budgets_for_user(
        &self,
        user_id: &str,
        budgets: Vec<RemoteBudgetPayload>,
    ) -> Result<usize, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut applied = 0usize;

        for remote in budgets {
            let Ok(remote_user_id) = validate_user_id(&remote.user_id) else {
                continue;
            };
            if remote_user_id != canonical_user_id {
                continue;
            }
            let Ok(budget_id) = validate_entity_uuid(&remote.id, "budget_id") else {
                continue;
            };
            let category_id = match remote.category_id.as_deref() {
                Some(raw) if !raw.trim().is_empty() => {
                    Some(validate_entity_uuid(raw, "category_id")?)
                }
                _ => None,
            };

            let local_meta = connection
                .query_row(
                    "select sync_version, updated_at from budgets where id = ?1",
                    params![budget_id],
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
                    "insert into budgets (
                        id, user_id, category_id, name, amount, period_type,
                        starts_at, ends_at, sync_version, deleted_at, created_at, updated_at
                     ) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                     on conflict(id) do update set
                        user_id = excluded.user_id,
                        category_id = excluded.category_id,
                        name = excluded.name,
                        amount = excluded.amount,
                        period_type = excluded.period_type,
                        starts_at = excluded.starts_at,
                        ends_at = excluded.ends_at,
                        sync_version = excluded.sync_version,
                        deleted_at = excluded.deleted_at,
                        updated_at = excluded.updated_at",
                    params![
                        budget_id,
                        canonical_user_id,
                        category_id,
                        remote.name,
                        remote.amount,
                        remote.period_type,
                        remote.starts_at,
                        remote.ends_at,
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

    pub fn list_pending_sync_for_user(&self, user_id: &str) -> Result<Vec<SyncOutboxItem>, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        let mut statement = connection
            .prepare(
                "select id, user_id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
                 from sync_outbox
                 where user_id = ?1
                 order by case entity_type when 'account' then 0 when 'category' then 1 when 'budget' then 2 else 3 end, created_at asc",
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

    pub fn discard_pending_sync_for_entity_for_user(
        &self,
        user_id: &str,
        entity_type: &str,
        entity_id: &str,
    ) -> Result<usize, String> {
        let canonical_user_id = validate_user_id(user_id)?;
        let canonical_entity_id = validate_entity_uuid(entity_id, "entity_id")?;
        let normalized_type = entity_type.trim().to_lowercase();
        if !matches!(
            normalized_type.as_str(),
            "account" | "category" | "transaction" | "budget"
        ) {
            return Err("Jenis entitas sinkronisasi tidak valid.".to_string());
        }
        let connection = self.connection.lock().map_err(|error| error.to_string())?;
        connection
            .execute(
                "delete from sync_outbox
                 where user_id = ?1 and entity_type = ?2 and entity_id = ?3",
                params![canonical_user_id, normalized_type, canonical_entity_id],
            )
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

const MAX_EXPORT_BYTES: usize = 50 * 1024 * 1024;

fn sanitize_export_file_name(file_name: &str) -> Result<String, String> {
    let trimmed = file_name.trim();
    if trimmed.is_empty() || trimmed.len() > 120 {
        return Err("Nama berkas ekspor tidak valid.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("Nama berkas ekspor mengandung karakter yang tidak diizinkan.".to_string());
    }
    if trimmed.starts_with('.') || trimmed.contains("..") {
        return Err("Nama berkas ekspor tidak valid.".to_string());
    }
    let lower = trimmed.to_lowercase();
    if !(lower.ends_with(".csv") || lower.ends_with(".json")) {
        return Err("Format berkas ekspor harus CSV atau JSON.".to_string());
    }
    Ok(trimmed.to_string())
}

fn resolve_unique_export_path(dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = file_name.rsplit_once('.').unwrap_or((file_name, ""));
    for index in 1..1000 {
        let next = dir.join(format!("{stem} ({index}).{ext}"));
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{stem}-{}.{ext}", Uuid::new_v4()))
}

fn enqueue_sync_upsert(
    connection: &Connection,
    user_id: &str,
    entity_type: &str,
    entity_id: &str,
    payload: &str,
    now: &str,
) -> Result<(), String> {
    let existing_id = connection
        .query_row(
            "select id from sync_outbox
             where user_id = ?1 and entity_type = ?2 and entity_id = ?3 and operation = 'upsert'
             limit 1",
            params![user_id, entity_type, entity_id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    if let Some(id) = existing_id {
        connection
            .execute(
                "update sync_outbox
                 set payload = ?1, attempts = 0, last_error = null, created_at = ?2
                 where id = ?3",
                params![payload, now, id],
            )
            .map_err(|error| error.to_string())?;
    } else {
        connection
            .execute(
                "insert into sync_outbox (
                    id, user_id, entity_type, entity_id, operation, payload, attempts, last_error, created_at
                 ) values (?1, ?2, ?3, ?4, 'upsert', ?5, 0, null, ?6)",
                params![
                    Uuid::new_v4().to_string(),
                    user_id,
                    entity_type,
                    entity_id,
                    payload,
                    now
                ],
            )
            .map_err(|error| error.to_string())?;
    }

    Ok(())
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

fn validate_non_empty(value: &str, label: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} wajib diisi."));
    }
    Ok(trimmed.to_string())
}

fn normalize_optional_text(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn validate_account_type(account_type: &str) -> Result<String, String> {
    let normalized = account_type.trim().to_lowercase();
    match normalized.as_str() {
        "bank" | "cash" | "card" | "investment" | "other" => Ok(normalized),
        _ => Err("Jenis dompet tidak valid.".to_string()),
    }
}

fn validate_category_kind(kind: &str) -> Result<String, String> {
    let normalized = kind.trim().to_lowercase();
    match normalized.as_str() {
        "income" | "expense" => Ok(normalized),
        _ => Err("Jenis kategori tidak valid.".to_string()),
    }
}

fn validate_transaction_kind(kind: &str) -> Result<String, String> {
    let normalized = kind.trim().to_lowercase();
    match normalized.as_str() {
        "income" | "expense" | "transfer" => Ok(normalized),
        _ => Err("Jenis transaksi tidak valid.".to_string()),
    }
}

fn validate_budget_period(period_type: &str) -> Result<String, String> {
    let normalized = period_type.trim().to_lowercase();
    match normalized.as_str() {
        "weekly" | "monthly" | "yearly" | "custom" => Ok(normalized),
        _ => Err("Periode anggaran tidak valid.".to_string()),
    }
}

fn row_to_budget(row: &rusqlite::Row<'_>) -> rusqlite::Result<Budget> {
    let created_at: String = row.get(10)?;
    let updated_at: String = row.get(11)?;
    Ok(Budget {
        id: row.get(0)?,
        user_id: row.get(1)?,
        category_id: row.get(2)?,
        name: row.get(3)?,
        amount: row.get(4)?,
        period_type: row.get(5)?,
        starts_at: row.get(6)?,
        ends_at: row.get(7)?,
        sync_version: row.get(8)?,
        deleted_at: row.get(9)?,
        created_at: DateTime::parse_from_rfc3339(&created_at)
            .map(|value| value.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now()),
        updated_at: DateTime::parse_from_rfc3339(&updated_at)
            .map(|value| value.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now()),
    })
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

fn row_to_category(row: &rusqlite::Row<'_>) -> rusqlite::Result<Category> {
    let created_at: String = row.get(8)?;
    let updated_at: String = row.get(9)?;
    Ok(Category {
        id: row.get(0)?,
        user_id: row.get(1)?,
        name: row.get(2)?,
        kind: row.get(3)?,
        color: row.get(4)?,
        icon: row.get(5)?,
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
#[serde(rename_all = "camelCase")]
pub struct UpsertAccountInput {
    pub name: String,
    #[serde(alias = "type")]
    pub account_type: String,
    #[serde(alias = "opening_balance")]
    pub opening_balance: i64,
    pub currency: Option<String>,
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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCategoryInput {
    pub name: String,
    pub kind: String,
    pub color: Option<String>,
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RemoteCategoryPayload {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub kind: String,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub sync_version: i64,
    pub deleted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertBudgetInput {
    #[serde(alias = "category_id")]
    pub category_id: Option<String>,
    pub name: String,
    pub amount: i64,
    #[serde(alias = "period_type")]
    pub period_type: String,
    #[serde(alias = "starts_at")]
    pub starts_at: String,
    #[serde(alias = "ends_at")]
    pub ends_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RemoteBudgetPayload {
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
    pub created_at: String,
    pub updated_at: String,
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
fn create_account(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    input: UpsertAccountInput,
) -> Result<Account, String> {
    state.create_account_for_user(&user_id, input)
}

#[tauri::command]
fn update_account(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    account_id: String,
    input: UpsertAccountInput,
) -> Result<Account, String> {
    state.update_account_for_user(&user_id, &account_id, input)
}

#[tauri::command]
fn delete_account(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    account_id: String,
) -> Result<(), String> {
    state.delete_account_for_user(&user_id, &account_id)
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
fn ensure_default_categories(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<Category>, String> {
    state.ensure_default_categories_for_user(&user_id)
}

#[tauri::command]
fn list_categories(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<Category>, String> {
    state.list_categories_for_user(&user_id)
}

#[tauri::command]
fn create_category(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    input: UpsertCategoryInput,
) -> Result<Category, String> {
    state.create_category_for_user(&user_id, input)
}

#[tauri::command]
fn update_category(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    category_id: String,
    input: UpsertCategoryInput,
) -> Result<Category, String> {
    state.update_category_for_user(&user_id, &category_id, input)
}

#[tauri::command]
fn delete_category(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    category_id: String,
) -> Result<(), String> {
    state.delete_category_for_user(&user_id, &category_id)
}

#[tauri::command]
fn upsert_remote_categories(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    categories: Vec<RemoteCategoryPayload>,
) -> Result<usize, String> {
    state.upsert_remote_categories_for_user(&user_id, categories)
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
fn update_transaction(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    transaction_id: String,
    input: CreateTransactionInput,
) -> Result<Transaction, String> {
    state.update_transaction_for_user(&user_id, &transaction_id, input)
}

#[tauri::command]
fn delete_transaction(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    transaction_id: String,
) -> Result<(), String> {
    state.delete_transaction_for_user(&user_id, &transaction_id)
}

#[tauri::command]
fn list_transactions(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<Transaction>, String> {
    state.list_transactions_for_user(&user_id)
}

#[tauri::command]
fn list_budgets(
    state: tauri::State<LocalDatabase>,
    user_id: String,
) -> Result<Vec<Budget>, String> {
    state.list_budgets_for_user(&user_id)
}

#[tauri::command]
fn create_budget(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    input: UpsertBudgetInput,
) -> Result<Budget, String> {
    state.create_budget_for_user(&user_id, input)
}

#[tauri::command]
fn update_budget(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    budget_id: String,
    input: UpsertBudgetInput,
) -> Result<Budget, String> {
    state.update_budget_for_user(&user_id, &budget_id, input)
}

#[tauri::command]
fn delete_budget(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    budget_id: String,
) -> Result<(), String> {
    state.delete_budget_for_user(&user_id, &budget_id)
}

#[tauri::command]
fn upsert_remote_budgets(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    budgets: Vec<RemoteBudgetPayload>,
) -> Result<usize, String> {
    state.upsert_remote_budgets_for_user(&user_id, budgets)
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

#[tauri::command]
fn discard_pending_sync_for_entity(
    state: tauri::State<LocalDatabase>,
    user_id: String,
    entity_type: String,
    entity_id: String,
) -> Result<usize, String> {
    state.discard_pending_sync_for_entity_for_user(&user_id, &entity_type, &entity_id)
}

#[tauri::command]
fn export_file(
    app: tauri::AppHandle,
    file_name: String,
    contents: String,
) -> Result<String, String> {
    let safe_name = sanitize_export_file_name(&file_name)?;
    if contents.len() > MAX_EXPORT_BYTES {
        return Err("Berkas ekspor terlalu besar.".to_string());
    }
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .or_else(|_| app.path().home_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|error| error.to_string())?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let target = resolve_unique_export_path(&dir, &safe_name);
    fs::write(&target, contents.as_bytes()).map_err(|error| error.to_string())?;
    Ok(target.to_string_lossy().to_string())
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
            create_account,
            update_account,
            delete_account,
            upsert_remote_accounts,
            ensure_default_categories,
            list_categories,
            create_category,
            update_category,
            delete_category,
            upsert_remote_categories,
            upsert_remote_transactions,
            create_transaction,
            update_transaction,
            delete_transaction,
            list_transactions,
            list_budgets,
            create_budget,
            update_budget,
            delete_budget,
            upsert_remote_budgets,
            list_pending_sync,
            complete_sync_item,
            record_sync_error,
            get_sync_status,
            discard_pending_sync_for_entity,
            export_file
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
    fn account_crud_validates_guards_and_coalesces_outbox() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let first = db.ensure_default_account_for_user(user_a()).expect("first");
        assert!(db.delete_account_for_user(user_a(), &first.id).is_err());

        let bank = db
            .create_account_for_user(
                user_a(),
                UpsertAccountInput {
                    name: "BCA Utama".to_string(),
                    account_type: "bank".to_string(),
                    opening_balance: 5_000_000,
                    currency: Some("IDR".to_string()),
                },
            )
            .expect("create bank");

        let updated = db
            .update_account_for_user(
                user_a(),
                &bank.id,
                UpsertAccountInput {
                    name: "BCA Prioritas".to_string(),
                    account_type: "bank".to_string(),
                    opening_balance: 7_500_000,
                    currency: None,
                },
            )
            .expect("update bank");
        assert_eq!(updated.sync_version, 2);
        assert_eq!(updated.name, "BCA Prioritas");

        // Outbox coalesced: only 2 rows total (first + bank).
        let outbox = db.list_pending_sync_for_user(user_a()).unwrap();
        assert_eq!(outbox.len(), 2);

        // Attach active transaction to bank -> delete must fail.
        let tx = db
            .create_transaction_for_user(
                user_a(),
                CreateTransactionInput {
                    account_id: bank.id.clone(),
                    category_id: None,
                    name: "Transfer masuk".to_string(),
                    amount: 100_000,
                    kind: "income".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: None,
                },
            )
            .expect("tx");
        assert!(db.delete_account_for_user(user_a(), &bank.id).is_err());

        // Delete transaction -> account delete succeeds.
        db.delete_transaction_for_user(user_a(), &tx.id)
            .expect("delete tx");
        db.delete_account_for_user(user_a(), &bank.id)
            .expect("delete bank");

        let remaining = db.list_accounts_for_user(user_a()).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, first.id);
    }

    #[test]
    fn categories_seed_once_and_support_full_crud() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let seeded = db.ensure_default_categories_for_user(user_a()).unwrap();
        assert_eq!(seeded.len(), 6);

        // Soft-delete all seeded categories and ensure they are NOT re-seeded.
        for cat in &seeded {
            db.delete_category_for_user(user_a(), &cat.id).unwrap();
        }
        let after_reseed_attempt = db.ensure_default_categories_for_user(user_a()).unwrap();
        assert!(after_reseed_attempt.is_empty());

        let created = db
            .create_category_for_user(
                user_a(),
                UpsertCategoryInput {
                    name: "Kesehatan".to_string(),
                    kind: "expense".to_string(),
                    color: Some("#2f8e69".to_string()),
                    icon: None,
                },
            )
            .unwrap();
        let updated = db
            .update_category_for_user(
                user_a(),
                &created.id,
                UpsertCategoryInput {
                    name: "Medis".to_string(),
                    kind: "expense".to_string(),
                    color: Some("#3158d4".to_string()),
                    icon: None,
                },
            )
            .unwrap();
        assert_eq!(updated.sync_version, 2);
        assert_eq!(updated.name, "Medis");
    }

    #[test]
    fn create_update_delete_transaction_validates_relations_and_orders_outbox() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let account_a = db.ensure_default_account_for_user(user_a()).expect("acct a");
        let _account_b = db.ensure_default_account_for_user(user_b()).expect("acct b");
        let cat_a = db
            .create_category_for_user(
                user_a(),
                UpsertCategoryInput {
                    name: "Kopi".to_string(),
                    kind: "expense".to_string(),
                    color: Some("#d8684c".to_string()),
                    icon: None,
                },
            )
            .expect("cat a");

        // Reject invalid owner / account / cross-user category.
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
        assert!(
            db.create_transaction_for_user(
                user_b(),
                CreateTransactionInput {
                    account_id: account_a.id.clone(),
                    category_id: Some(cat_a.id.clone()),
                    name: "Cross user".to_string(),
                    amount: 1000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: None,
                },
            )
            .is_err()
        );

        let tx = db
            .create_transaction_for_user(
                user_a(),
                CreateTransactionInput {
                    account_id: account_a.id.clone(),
                    category_id: Some(cat_a.id.clone()),
                    name: "Makan siang".to_string(),
                    amount: 45_000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: Some("Warung".to_string()),
                },
            )
            .expect("create tx");

        let updated = db
            .update_transaction_for_user(
                user_a(),
                &tx.id,
                CreateTransactionInput {
                    account_id: account_a.id.clone(),
                    category_id: Some(cat_a.id.clone()),
                    name: "Makan malam".to_string(),
                    amount: 75_000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: Some("Restoran".to_string()),
                },
            )
            .expect("update tx");
        assert_eq!(updated.sync_version, 2);
        assert_eq!(updated.amount, 75_000);

        let outbox_a = db.list_pending_sync_for_user(user_a()).unwrap();
        assert_eq!(outbox_a.len(), 3);
        assert_eq!(outbox_a[0].entity_type, "account");
        assert_eq!(outbox_a[1].entity_type, "category");
        assert_eq!(outbox_a[2].entity_type, "transaction");

        db.delete_transaction_for_user(user_a(), &tx.id)
            .expect("delete tx");
        assert_eq!(db.list_transactions_for_user(user_a()).unwrap().len(), 0);
        assert_eq!(db.list_transactions_for_user(user_b()).unwrap().len(), 0);
    }

    #[test]
    fn budgets_crud_validates_inputs_and_orders_outbox() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let account_a = db.ensure_default_account_for_user(user_a()).expect("acct a");
        let cat_a = db
            .create_category_for_user(
                user_a(),
                UpsertCategoryInput {
                    name: "Makan".to_string(),
                    kind: "expense".to_string(),
                    color: Some("#d8684c".to_string()),
                    icon: None,
                },
            )
            .expect("cat a");

        // Reject amount <= 0
        assert!(
            db.create_budget_for_user(
                user_a(),
                UpsertBudgetInput {
                    category_id: Some(cat_a.id.clone()),
                    name: "Invalid".to_string(),
                    amount: 0,
                    period_type: "monthly".to_string(),
                    starts_at: "2026-12-01".to_string(),
                    ends_at: None,
                },
            )
            .is_err()
        );

        // Reject custom period without ends_at and ends_at < starts_at
        assert!(
            db.create_budget_for_user(
                user_a(),
                UpsertBudgetInput {
                    category_id: None,
                    name: "Custom invalid".to_string(),
                    amount: 500_000,
                    period_type: "custom".to_string(),
                    starts_at: "2026-12-10".to_string(),
                    ends_at: None,
                },
            )
            .is_err()
        );
        assert!(
            db.create_budget_for_user(
                user_a(),
                UpsertBudgetInput {
                    category_id: None,
                    name: "Date invalid".to_string(),
                    amount: 500_000,
                    period_type: "custom".to_string(),
                    starts_at: "2026-12-10".to_string(),
                    ends_at: Some("2026-12-05".to_string()),
                },
            )
            .is_err()
        );

        // Reject cross-user category
        assert!(
            db.create_budget_for_user(
                user_b(),
                UpsertBudgetInput {
                    category_id: Some(cat_a.id.clone()),
                    name: "Cross user".to_string(),
                    amount: 500_000,
                    period_type: "monthly".to_string(),
                    starts_at: "2026-12-01".to_string(),
                    ends_at: None,
                },
            )
            .is_err()
        );

        let budget = db
            .create_budget_for_user(
                user_a(),
                UpsertBudgetInput {
                    category_id: Some(cat_a.id.clone()),
                    name: "Makan Bulanan".to_string(),
                    amount: 1_500_000,
                    period_type: "monthly".to_string(),
                    starts_at: "2026-12-01".to_string(),
                    ends_at: None,
                },
            )
            .expect("create budget");

        let updated = db
            .update_budget_for_user(
                user_a(),
                &budget.id,
                UpsertBudgetInput {
                    category_id: Some(cat_a.id.clone()),
                    name: "Makan Desember".to_string(),
                    amount: 2_000_000,
                    period_type: "monthly".to_string(),
                    starts_at: "2026-12-01".to_string(),
                    ends_at: None,
                },
            )
            .expect("update budget");
        assert_eq!(updated.sync_version, 2);
        assert_eq!(updated.amount, 2_000_000);

        let _tx = db
            .create_transaction_for_user(
                user_a(),
                CreateTransactionInput {
                    account_id: account_a.id,
                    category_id: Some(cat_a.id),
                    name: "Sate".to_string(),
                    amount: 50_000,
                    kind: "expense".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: None,
                },
            )
            .expect("create tx");

        let outbox = db.list_pending_sync_for_user(user_a()).unwrap();
        assert_eq!(outbox.len(), 4);
        assert_eq!(outbox[0].entity_type, "account");
        assert_eq!(outbox[1].entity_type, "category");
        assert_eq!(outbox[2].entity_type, "budget");
        assert_eq!(outbox[3].entity_type, "transaction");

        db.delete_budget_for_user(user_a(), &budget.id)
            .expect("delete budget");
        assert!(db.list_budgets_for_user(user_a()).unwrap().is_empty());
    }

    #[test]
    fn account_delete_guard_blocks_transfer_destination_wallet() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let source = db.ensure_default_account_for_user(user_a()).expect("source");
        let dest = db
            .create_account_for_user(
                user_a(),
                UpsertAccountInput {
                    name: "BCA Tabungan".to_string(),
                    account_type: "bank".to_string(),
                    opening_balance: 0,
                    currency: Some("IDR".to_string()),
                },
            )
            .expect("dest");

        let transfer = db
            .create_transaction_for_user(
                user_a(),
                CreateTransactionInput {
                    account_id: source.id,
                    category_id: None,
                    name: "Pindah saldo".to_string(),
                    amount: 250_000,
                    kind: "transfer".to_string(),
                    transaction_date: "2026-12-19".to_string(),
                    notes: Some(format!("[transfer:{}] Setoran awal", dest.id)),
                },
            )
            .expect("create transfer");

        // Deleting destination must fail while transfer is active.
        assert!(db.delete_account_for_user(user_a(), &dest.id).is_err());

        // Deleting transfer unblocks destination soft-delete.
        db.delete_transaction_for_user(user_a(), &transfer.id)
            .expect("delete transfer");
        db.delete_account_for_user(user_a(), &dest.id)
            .expect("delete dest");
    }

    #[test]
    fn discard_pending_sync_removes_only_target_entity() {
        let db = LocalDatabase::open_in_memory().expect("open db");
        let account = db.ensure_default_account_for_user(user_a()).expect("acct");
        let category = db
            .create_category_for_user(
                user_a(),
                UpsertCategoryInput {
                    name: "Hiburan".to_string(),
                    kind: "expense".to_string(),
                    color: Some("#7c3aed".to_string()),
                    icon: None,
                },
            )
            .expect("cat");

        assert!(
            db.discard_pending_sync_for_entity_for_user(user_a(), "invalid", &account.id)
                .is_err()
        );
        assert!(
            db.discard_pending_sync_for_entity_for_user("local", "account", &account.id)
                .is_err()
        );

        let removed = db
            .discard_pending_sync_for_entity_for_user(user_a(), "account", &account.id)
            .unwrap();
        assert_eq!(removed, 1);

        let outbox = db.list_pending_sync_for_user(user_a()).unwrap();
        assert_eq!(outbox.len(), 1);
        assert_eq!(outbox[0].entity_id, category.id);

        // Another user cannot discard user A's outbox entries.
        assert_eq!(
            db.discard_pending_sync_for_entity_for_user(user_b(), "category", &category.id)
                .unwrap(),
            0
        );
        assert_eq!(db.list_pending_sync_for_user(user_a()).unwrap().len(), 1);
    }

    #[test]
    fn export_file_name_is_sanitized_and_paths_never_overwrite() {
        assert!(sanitize_export_file_name("arca-transaksi-2026-12-19.csv").is_ok());
        assert!(sanitize_export_file_name("arca-cadangan-2026-12-19.json").is_ok());
        assert!(sanitize_export_file_name("../etc/passwd.csv").is_err());
        assert!(sanitize_export_file_name("folder/file.csv").is_err());
        assert!(sanitize_export_file_name(".hidden.csv").is_err());
        assert!(sanitize_export_file_name("script.sh").is_err());
        assert!(sanitize_export_file_name("").is_err());

        let dir = std::env::temp_dir().join(format!("arca-export-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let first = resolve_unique_export_path(&dir, "data.csv");
        assert_eq!(first, dir.join("data.csv"));
        fs::write(&first, "a").unwrap();
        let second = resolve_unique_export_path(&dir, "data.csv");
        assert_eq!(second, dir.join("data (1).csv"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
