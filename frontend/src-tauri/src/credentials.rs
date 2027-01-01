//! Remembered API keys, encrypted for the current Windows user with DPAPI.
//! Each file is bound to this workspace folder and to a caller-supplied context,
//! so a copied or renamed file cannot be used for a different purpose.
use std::{fs, io, path::{Path, PathBuf}};

const FOLDER: &str = "credentials";
const MAX_SECRET: usize = 1024;
const UNREADABLE: &str = "The saved key cannot be read here. Forget it and enter it again.";
const UNSAVED: &str = "Could not save the key on this computer.";

pub struct Vault { dir: PathBuf, workspace: String }

impl Vault {
    pub fn new(workspace: &Path) -> Self {
        Self { dir: workspace.join(FOLDER), workspace: workspace.to_string_lossy().to_lowercase() }
    }

    fn file(&self, name: &str) -> PathBuf { self.dir.join(format!("{name}.bin")) }

    fn entropy(&self, context: &str) -> Vec<u8> {
        format!("pantheon-credential-v1\0{}\0{context}", self.workspace).into_bytes()
    }

    fn folder_is_plain(&self) -> bool {
        crate::paths::ensure_plain(&self.dir, true).is_ok()
    }

    /// True when a key file is present, even if it cannot be decrypted.
    pub fn stored(&self, name: &str) -> bool { self.file(name).is_file() }

    pub fn save(&self, name: &str, context: &str, secret: &str) -> Result<(), String> {
        if secret.is_empty() || secret.len() > MAX_SECRET { return Err(UNSAVED.into()); }
        match fs::create_dir(&self.dir) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err(UNSAVED.into()),
        }
        if !self.folder_is_plain() { return Err(UNSAVED.into()); }
        let sealed = dpapi::protect(secret.as_bytes(), &self.entropy(context)).ok_or(UNSAVED)?;
        let file = self.file(name);
        let next = file.with_extension("tmp");
        fs::write(&next, sealed).and_then(|()| fs::rename(&next, &file)).map_err(|_| UNSAVED.to_string())
    }

    /// `Ok(None)` means nothing is saved under this name.
    pub fn load(&self, name: &str, context: &str) -> Result<Option<String>, String> {
        let file = self.file(name);
        if fs::symlink_metadata(&file).is_err_and(|err| err.kind() == io::ErrorKind::NotFound) {
            return Ok(None);
        }
        if !self.folder_is_plain() { return Err(UNREADABLE.into()); }
        fs::read(file).ok()
            .and_then(|sealed| dpapi::unprotect(&sealed, &self.entropy(context)))
            .and_then(|plain| String::from_utf8(plain).ok())
            .map(Some)
            .ok_or_else(|| UNREADABLE.to_string())
    }

    pub fn forget(&self, name: &str) -> Result<(), String> {
        let file = self.file(name);
        let _ = fs::remove_file(file.with_extension("tmp"));
        match fs::remove_file(file) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err("Could not remove the saved key.".into()),
        }
    }
}

#[cfg(windows)]
mod dpapi {
    use std::{ffi::c_void, ptr};

    #[repr(C)]
    struct Blob { len: u32, data: *mut u8 }

    const UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(input: *const Blob, description: *const u16, entropy: *const Blob,
            reserved: *const c_void, prompt: *const c_void, flags: u32, output: *mut Blob) -> i32;
        fn CryptUnprotectData(input: *const Blob, description: *mut *mut u16, entropy: *const Blob,
            reserved: *const c_void, prompt: *const c_void, flags: u32, output: *mut Blob) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }

    fn view(bytes: &[u8]) -> Option<Blob> {
        Some(Blob { len: u32::try_from(bytes.len()).ok()?, data: bytes.as_ptr() as *mut u8 })
    }

    /// Copies a DPAPI output buffer, wipes it and releases it.
    unsafe fn take(output: Blob) -> Vec<u8> {
        let bytes = std::slice::from_raw_parts(output.data, output.len as usize).to_vec();
        for offset in 0..output.len as usize { ptr::write_volatile(output.data.add(offset), 0); }
        LocalFree(output.data.cast());
        bytes
    }

    pub fn protect(plain: &[u8], entropy: &[u8]) -> Option<Vec<u8>> {
        let (input, entropy) = (view(plain)?, view(entropy)?);
        let mut output = Blob { len: 0, data: ptr::null_mut() };
        // SAFETY: the input blobs borrow live slices and DPAPI only reads them.
        unsafe {
            if CryptProtectData(&input, ptr::null(), &entropy, ptr::null(), ptr::null(), UI_FORBIDDEN, &mut output) == 0 {
                return None;
            }
            Some(take(output))
        }
    }

    pub fn unprotect(sealed: &[u8], entropy: &[u8]) -> Option<Vec<u8>> {
        let (input, entropy) = (view(sealed)?, view(entropy)?);
        let mut output = Blob { len: 0, data: ptr::null_mut() };
        // SAFETY: as above. A null description pointer asks for no description.
        unsafe {
            if CryptUnprotectData(&input, ptr::null_mut(), &entropy, ptr::null(), ptr::null(), UI_FORBIDDEN, &mut output) == 0 {
                return None;
            }
            Some(take(output))
        }
    }
}

#[cfg(not(windows))]
mod dpapi {
    pub fn protect(_: &[u8], _: &[u8]) -> Option<Vec<u8>> { None }
    pub fn unprotect(_: &[u8], _: &[u8]) -> Option<Vec<u8>> { None }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use crate::paths::test_support::TestDir;
    const FAKE: &str = "synthetic-test-key-not-real";

    #[test]
    fn saves_encrypted_and_forgets() {
        let dir = TestDir::new("vault");
        let vault = Vault::new(dir.path());
        assert_eq!(vault.load("provider-openai", "openai").unwrap(), None);
        vault.save("provider-openai", "openai", FAKE).unwrap();
        let bytes = fs::read(vault.file("provider-openai")).unwrap();
        assert!(!bytes.windows(FAKE.len()).any(|part| part == FAKE.as_bytes()));
        assert_eq!(Vault::new(dir.path()).load("provider-openai", "openai").unwrap().as_deref(), Some(FAKE));
        vault.forget("provider-openai").unwrap();
        vault.forget("provider-openai").unwrap();
        assert!(!vault.stored("provider-openai"));
    }

    #[test]
    fn a_key_is_bound_to_its_workspace_and_context() {
        let (first, second) = (TestDir::new("vault-a"), TestDir::new("vault-b"));
        let vault = Vault::new(first.path());
        vault.save("tunnel-1", "project-1", FAKE).unwrap();
        assert!(vault.load("tunnel-1", "project-2").is_err());
        let other = Vault::new(second.path());
        fs::create_dir(second.path().join(FOLDER)).unwrap();
        fs::copy(vault.file("tunnel-1"), other.file("tunnel-1")).unwrap();
        assert!(other.load("tunnel-1", "project-1").is_err());
    }
}
