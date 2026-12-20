use std::fs;
use std::path::PathBuf;
use tauri::Manager;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use keyring::{Entry, Error as KeyringError};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub const KEYRING_SERVICE: &str = "com.fathanra.money-manager";
pub const MAX_CHUNK_BYTES: usize = 1800;
const CHUNK_HEADER_PREFIX: &str = "__chunked__:";

pub fn validate_auth_key(key: &str) -> Result<(), String> {
    if !key.starts_with("arca-supabase-auth") {
        return Err("Kunci penyimpanan sesi tidak diizinkan.".to_string());
    }
    if !(18..=128).contains(&key.len()) {
        return Err("Panjang kunci penyimpanan sesi tidak valid.".to_string());
    }
    if !key
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
    {
        return Err("Karakter kunci penyimpanan sesi tidak valid.".to_string());
    }
    Ok(())
}

pub trait CredentialBackend {
    fn get_raw(&self, account: &str) -> Result<Option<String>, String>;
    fn set_raw(&self, account: &str, value: &str) -> Result<(), String>;
    fn delete_raw(&self, account: &str) -> Result<(), String>;
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub struct OsKeyringBackend;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl CredentialBackend for OsKeyringBackend {
    fn get_raw(&self, account: &str) -> Result<Option<String>, String> {
        let entry = Entry::new(KEYRING_SERVICE, account).map_err(|error| error.to_string())?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn set_raw(&self, account: &str, value: &str) -> Result<(), String> {
        let entry = Entry::new(KEYRING_SERVICE, account).map_err(|error| error.to_string())?;
        entry
            .set_password(value)
            .map_err(|error| error.to_string())
    }

    fn delete_raw(&self, account: &str) -> Result<(), String> {
        let entry = Entry::new(KEYRING_SERVICE, account).map_err(|error| error.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

#[allow(dead_code)]
pub struct FileCredentialBackend {
    dir: PathBuf,
}

#[allow(dead_code)]
impl FileCredentialBackend {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    pub fn for_app(app: &tauri::AppHandle) -> Result<Self, String> {
        let base_dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
        Ok(Self::new(base_dir.join("auth_store")))
    }

    fn validate_account_name(account: &str) -> Result<(), String> {
        if account.is_empty() || account.len() > 160 {
            return Err("Nama entri penyimpanan sesi tidak valid.".to_string());
        }
        if account.contains("..")
            || !account
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
        {
            return Err("Karakter entri penyimpanan sesi tidak valid.".to_string());
        }
        Ok(())
    }

    fn entry_path(&self, account: &str) -> Result<PathBuf, String> {
        Self::validate_account_name(account)?;
        Ok(self.dir.join(format!("{account}.dat")))
    }

    fn ensure_secure_dir(&self) -> Result<(), String> {
        fs::create_dir_all(&self.dir).map_err(|error| error.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.dir, fs::Permissions::from_mode(0o700));
        }
        Ok(())
    }
}

impl CredentialBackend for FileCredentialBackend {
    fn get_raw(&self, account: &str) -> Result<Option<String>, String> {
        let path = self.entry_path(account)?;
        match fs::read_to_string(&path) {
            Ok(secret) => Ok(Some(secret)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn set_raw(&self, account: &str, value: &str) -> Result<(), String> {
        let path = self.entry_path(account)?;
        self.ensure_secure_dir()?;
        fs::write(&path, value.as_bytes()).map_err(|error| error.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }

    fn delete_raw(&self, account: &str) -> Result<(), String> {
        let path = self.entry_path(account)?;
        match fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

fn chunk_account_name(key: &str, index: usize) -> String {
    format!("{key}__chunk_{index}")
}

fn parse_chunk_count(raw: &str) -> Option<usize> {
    let count_str = raw.strip_prefix(CHUNK_HEADER_PREFIX)?;
    count_str.parse::<usize>().ok().filter(|&count| count > 0)
}

pub fn split_utf8_chunks(value: &str, max_bytes: usize) -> Vec<&str> {
    if value.is_empty() {
        return vec![""];
    }
    let mut chunks = Vec::new();
    let mut start = 0;
    while start < value.len() {
        let mut end = (start + max_bytes).min(value.len());
        while end > start && !value.is_char_boundary(end) {
            end -= 1;
        }
        if end == start {
            // Advance at least one full UTF-8 character if max_bytes is smaller than a char.
            end = value[start..]
                .char_indices()
                .nth(1)
                .map(|(offset, _)| start + offset)
                .unwrap_or(value.len());
        }
        chunks.push(&value[start..end]);
        start = end;
    }
    chunks
}

fn delete_existing_chunks(backend: &dyn CredentialBackend, key: &str) -> Result<(), String> {
    if let Some(existing) = backend.get_raw(key)? {
        if let Some(chunk_count) = parse_chunk_count(&existing) {
            for index in 0..chunk_count {
                backend.delete_raw(&chunk_account_name(key, index))?;
            }
        }
    }
    Ok(())
}

pub fn get_session_value(
    backend: &dyn CredentialBackend,
    key: &str,
) -> Result<Option<String>, String> {
    validate_auth_key(key)?;
    let Some(raw) = backend.get_raw(key)? else {
        return Ok(None);
    };
    let Some(chunk_count) = parse_chunk_count(&raw) else {
        return Ok(Some(raw));
    };

    let mut combined = String::new();
    for index in 0..chunk_count {
        match backend.get_raw(&chunk_account_name(key, index))? {
            Some(part) => combined.push_str(&part),
            None => return Ok(None),
        }
    }
    Ok(Some(combined))
}

pub fn set_session_value(
    backend: &dyn CredentialBackend,
    key: &str,
    value: &str,
) -> Result<(), String> {
    validate_auth_key(key)?;
    delete_existing_chunks(backend, key)?;

    if value.len() <= MAX_CHUNK_BYTES {
        return backend.set_raw(key, value);
    }

    let chunks = split_utf8_chunks(value, MAX_CHUNK_BYTES);
    for (index, chunk) in chunks.iter().enumerate() {
        backend.set_raw(&chunk_account_name(key, index), chunk)?;
    }
    backend.set_raw(key, &format!("{CHUNK_HEADER_PREFIX}{}", chunks.len()))
}

pub fn remove_session_value(backend: &dyn CredentialBackend, key: &str) -> Result<(), String> {
    validate_auth_key(key)?;
    delete_existing_chunks(backend, key)?;
    backend.delete_raw(key)
}

#[tauri::command]
pub fn auth_get_session_item(
    #[allow(unused_variables)] app: tauri::AppHandle,
    key: String,
) -> Result<Option<String>, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return get_session_value(&OsKeyringBackend, &key);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let backend = FileCredentialBackend::for_app(&app)?;
        return get_session_value(&backend, &key);
    }
}

#[tauri::command]
pub fn auth_set_session_item(
    #[allow(unused_variables)] app: tauri::AppHandle,
    key: String,
    value: String,
) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return set_session_value(&OsKeyringBackend, &key, &value);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let backend = FileCredentialBackend::for_app(&app)?;
        return set_session_value(&backend, &key, &value);
    }
}

#[tauri::command]
pub fn auth_remove_session_item(
    #[allow(unused_variables)] app: tauri::AppHandle,
    key: String,
) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        return remove_session_value(&OsKeyringBackend, &key);
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let backend = FileCredentialBackend::for_app(&app)?;
        return remove_session_value(&backend, &key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    #[derive(Default)]
    struct MemoryBackend {
        store: RefCell<HashMap<String, String>>,
    }

    impl CredentialBackend for MemoryBackend {
        fn get_raw(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.store.borrow().get(account).cloned())
        }

        fn set_raw(&self, account: &str, value: &str) -> Result<(), String> {
            self.store
                .borrow_mut()
                .insert(account.to_string(), value.to_string());
            Ok(())
        }

        fn delete_raw(&self, account: &str) -> Result<(), String> {
            self.store.borrow_mut().remove(account);
            Ok(())
        }
    }

    #[test]
    fn small_session_round_trip_and_remove() {
        let backend = MemoryBackend::default();
        let key = "arca-supabase-auth";
        assert_eq!(get_session_value(&backend, key).unwrap(), None);

        set_session_value(&backend, key, r#"{"access_token":"abc"}"#).unwrap();
        assert_eq!(
            get_session_value(&backend, key).unwrap().as_deref(),
            Some(r#"{"access_token":"abc"}"#),
        );

        remove_session_value(&backend, key).unwrap();
        assert_eq!(get_session_value(&backend, key).unwrap(), None);
    }

    #[test]
    fn large_utf8_session_chunks_and_cleans_up_on_shrink() {
        let backend = MemoryBackend::default();
        let key = "arca-supabase-auth";
        let large_value = "é".repeat(2500); // 5000 bytes, 2-byte UTF-8 chars
        assert!(large_value.len() > 4000);

        set_session_value(&backend, key, &large_value).unwrap();
        assert_eq!(
            get_session_value(&backend, key).unwrap().as_deref(),
            Some(large_value.as_str()),
        );
        assert!(backend.store.borrow().len() > 2);

        // Shrink back to a small value — previous chunk entries must be deleted.
        set_session_value(&backend, key, "small-token").unwrap();
        assert_eq!(backend.store.borrow().len(), 1);
        assert_eq!(
            get_session_value(&backend, key).unwrap().as_deref(),
            Some("small-token"),
        );
    }

    #[test]
    fn missing_chunk_returns_none() {
        let backend = MemoryBackend::default();
        let key = "arca-supabase-auth";
        let large_value = "a".repeat(4200);
        set_session_value(&backend, key, &large_value).unwrap();
        backend
            .delete_raw(&chunk_account_name(key, 1))
            .expect("delete chunk");

        assert_eq!(get_session_value(&backend, key).unwrap(), None);
    }

    #[test]
    fn invalid_key_prefixes_are_rejected() {
        let backend = MemoryBackend::default();
        assert!(set_session_value(&backend, "other-app-secret", "val").is_err());
        assert!(get_session_value(&backend, "arca-supabase-auth/../evil").is_err());
        assert!(remove_session_value(&backend, "short").is_err());
        assert!(validate_auth_key("arca-supabase-auth-code-verifier").is_ok());
    }

    #[test]
    fn file_backend_round_trip_chunks_and_removes() {
        let unique = format!("arca-auth-test-{}", uuid::Uuid::new_v4());
        let dir = std::env::temp_dir().join(unique);
        let backend = FileCredentialBackend::new(dir.clone());
        let key = "arca-supabase-auth";

        assert_eq!(get_session_value(&backend, key).unwrap(), None);

        set_session_value(&backend, key, r#"{"access_token":"mobile"}"#).unwrap();
        assert_eq!(
            get_session_value(&backend, key).unwrap().as_deref(),
            Some(r#"{"access_token":"mobile"}"#),
        );

        let large_value = "é".repeat(2500);
        set_session_value(&backend, key, &large_value).unwrap();
        assert_eq!(
            get_session_value(&backend, key).unwrap().as_deref(),
            Some(large_value.as_str()),
        );

        // Shrink removes old chunk files.
        set_session_value(&backend, key, "compact").unwrap();
        assert_eq!(
            get_session_value(&backend, key).unwrap().as_deref(),
            Some("compact"),
        );
        let entry_count = fs::read_dir(&dir).unwrap().count();
        assert_eq!(entry_count, 1);

        remove_session_value(&backend, key).unwrap();
        assert_eq!(get_session_value(&backend, key).unwrap(), None);
        assert!(backend.get_raw("../escape").is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
