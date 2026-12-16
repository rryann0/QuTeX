//! Git logins kept in macOS's Keychain (v0.5 step 6): one generic password
//! for each server, under the service "QuTeX Git login", the account being
//! the server's name and the password "<user name>\n<password or token>".
//! Settings' Sync pane lists the servers (`git_logins` in settings.json) and
//! forgets them.
//!
//! With `QUTEX_KEYCHAIN` set to a file, a keychain in that file is used
//! instead, made if it isn't there: the tests and the trials by script use
//! one, so they never write to the login keychain.

use serde::{Deserialize, Serialize};

const SERVICE: &str = "QuTeX Git login";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Login {
    pub user: String,
    pub secret: String,
}

fn pack(login: &Login) -> Vec<u8> {
    format!("{}\n{}", login.user, login.secret).into_bytes()
}

fn unpack(bytes: &[u8]) -> Option<Login> {
    let text = String::from_utf8(bytes.to_vec()).ok()?;
    let (user, secret) = text.split_once('\n')?;
    Some(Login { user: user.to_string(), secret: secret.to_string() })
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use security_framework::os::macos::keychain::{CreateOptions, SecKeychain};
    use security_framework::os::macos::passwords::find_generic_password;
    use security_framework::passwords;

    // The keychain file the checks name, opened (or made) and unlocked.
    fn own() -> Result<Option<SecKeychain>, String> {
        let Some(path) = std::env::var_os("QUTEX_KEYCHAIN") else { return Ok(None) };
        let mut chain = if std::path::Path::new(&path).exists() {
            SecKeychain::open(&path).map_err(|e| e.to_string())?
        } else {
            CreateOptions::new().password("qutex").create(&path).map_err(|e| e.to_string())?
        };
        chain.unlock(Some("qutex")).map_err(|e| e.to_string())?;
        Ok(Some(chain))
    }

    pub fn get(host: &str) -> Option<Login> {
        match own().ok()? {
            Some(chain) => find_generic_password(Some(&[chain]), SERVICE, host).ok().and_then(|(p, _)| unpack(&p)),
            None => passwords::get_generic_password(SERVICE, host).ok().and_then(|p| unpack(&p)),
        }
    }

    pub fn keep(host: &str, login: &Login) -> Result<(), String> {
        match own()? {
            Some(chain) => chain.set_generic_password(SERVICE, host, &pack(login)).map_err(|e| e.to_string()),
            None => passwords::set_generic_password(SERVICE, host, &pack(login)).map_err(|e| e.to_string()),
        }
    }

    pub fn forget(host: &str) -> Result<(), String> {
        match own()? {
            Some(chain) => {
                if let Ok((_, item)) = find_generic_password(Some(&[chain]), SERVICE, host) {
                    item.delete();
                }
                Ok(())
            }
            None => match passwords::delete_generic_password(SERVICE, host) {
                // -25300: there was none.
                Err(e) if e.code() != -25300 => Err(e.to_string()),
                _ => Ok(()),
            },
        }
    }
}

/// The login kept for `host`, if any.
pub fn get(host: &str) -> Option<Login> {
    #[cfg(target_os = "macos")]
    return mac::get(host);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = host;
        None
    }
}

/// Keeps `login` for `host`, in place of any kept before.
pub fn keep(host: &str, login: &Login) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return mac::keep(host, login);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (host, pack(login));
        Err("Logins can be kept only on a Mac.".to_string())
    }
}

/// Forgets the login kept for `host`; none kept is no error.
pub fn forget(host: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return mac::forget(host);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = host;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::scratch;

    // One test, so the variable naming the keychain file isn't changed by
    // two at once.
    #[test]
    fn a_login_is_kept_found_replaced_and_forgotten_in_a_keychain_file() {
        let dir = scratch("keychain", true);
        // SAFETY: only this test sets or reads QUTEX_KEYCHAIN.
        unsafe { std::env::set_var("QUTEX_KEYCHAIN", dir.join("test.keychain-db")) };
        let host = "git.example.org";
        assert_eq!(get(host), None);
        keep(host, &Login { user: "git".into(), secret: "first".into() }).unwrap();
        assert_eq!(get(host), Some(Login { user: "git".into(), secret: "first".into() }));
        keep(host, &Login { user: "someone".into(), secret: "second\nwith a line".into() }).unwrap();
        assert_eq!(get(host), Some(Login { user: "someone".into(), secret: "second\nwith a line".into() }));
        assert_eq!(get("other.example.org"), None);
        forget(host).unwrap();
        assert_eq!(get(host), None);
        forget(host).unwrap();
        assert!(dir.join("test.keychain-db").exists());
        unsafe { std::env::remove_var("QUTEX_KEYCHAIN") };
    }
}
