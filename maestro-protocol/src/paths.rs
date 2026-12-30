//! Paths as strings: the app and the daemon match projects, worktrees and session directories by
//! comparing paths that were written down on different machines and at different times, so the
//! tidying they do before comparing has to be the same on both sides. Nothing here touches the
//! filesystem; resolving a path stays with whoever is on the machine it exists on. The one
//! exception is where home is, read from the environment.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// Maestro's per-user directory under home, and its per-project directory under a repository.
pub const MAESTRO_DIR: &str = ".maestro";

/// The installed apps' identifiers, stable and experimental, which name their directories in the OS
/// app-data location.
const INSTALLED_APP_IDS: [&str; 2] = ["com.maestro.app", "com.maestro.experimental"];

/// Refuse, in a debug build, a data directory belonging to the installed app.
///
/// A development build migrates the databases it opens, and the installed app then refuses them as
/// newer than it knows. A release build owns that directory and is never refused.
pub fn refuse_installed_data(dir: &Path) -> Result<(), String> {
    if cfg!(debug_assertions) && is_installed_data(dir) {
        return Err(format!(
            "a debug build does not open the installed app's data in {}; point MAESTRO_DATA_DIR \
             (the app) or MAESTRO_DAEMON_DIR (maestro-server) somewhere else, or use \
             `bun run tauri:dev`",
            dir.display()
        ));
    }
    Ok(())
}

fn is_installed_data(dir: &Path) -> bool {
    dir.components().any(|part| {
        INSTALLED_APP_IDS
            .iter()
            .any(|id| part.as_os_str().eq_ignore_ascii_case(id))
    })
}

/// The current user's home directory.
///
/// The platform's own variable first, `USERPROFILE` on Windows and `HOME` elsewhere, then the
/// other; a variable set to nothing counts as unset. Native first because Git for Windows and
/// MSYS users often have `HOME` set to somewhere else, and `~/.maestro` (tools, skills, MCP
/// servers, custom agents) and the deploy script's `$env:USERPROFILE` were always the profile
/// directory there.
pub fn home_dir() -> Result<PathBuf, String> {
    let (native, other) = if cfg!(windows) {
        ("USERPROFILE", "HOME")
    } else {
        ("HOME", "USERPROFILE")
    };
    first_set([std::env::var_os(native), std::env::var_os(other)])
        .ok_or_else(|| "Could not determine the home directory".to_string())
}

fn first_set(candidates: [Option<OsString>; 2]) -> Option<PathBuf> {
    candidates
        .into_iter()
        .flatten()
        .find(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// `~/.maestro`, where the per-user state of Maestro on this machine lives.
pub fn maestro_home() -> Result<PathBuf, String> {
    Ok(home_dir()?.join(MAESTRO_DIR))
}

/// `path` without the verbatim prefix Windows' `canonicalize` adds, which no other part of Maestro
/// ever shows or stores. A share comes back as `\\?\UNC\server\share`, whose plain spelling is
/// `\\server\share`.
pub fn strip_verbatim(path: &str) -> String {
    match path.strip_prefix(r"\\?\UNC\") {
        Some(share) => format!(r"\\{share}"),
        None => path.strip_prefix(r"\\?\").unwrap_or(path).to_string(),
    }
}

/// `path` as Maestro stores and compares it: no verbatim prefix, forward slashes, and no trailing
/// slash, except that a root keeps its own.
pub fn tidy_path(path: &str) -> String {
    let path = strip_verbatim(path).replace('\\', "/");
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        path
    } else {
        trimmed.to_string()
    }
}

/// True when `path` is `root` or a directory inside it.
///
/// Compared as strings, so the paths of deleted worktrees still match. Separators and trailing
/// slashes do not matter, and on a Windows host neither does case: a local path there can come
/// back in the case it has on disk rather than the case it was opened with. That makes the answer
/// "yes" more often, which is the safe side for every caller: a worktree some session is within is
/// kept rather than removed.
pub fn path_is_within(path: &str, root: &str) -> bool {
    let fold = |path: &str| {
        let path = tidy_path(path);
        if cfg!(windows) {
            path.to_lowercase()
        } else {
            path
        }
    };
    let (path, root) = (fold(path), fold(root));
    match path.strip_prefix(&root) {
        // `…/maestro` must not swallow `…/maestro-server`.
        Some(rest) => rest.is_empty() || rest.starts_with('/') || root.ends_with('/'),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_installed_app_s_directory_is_its_data() {
        let data = Path::new("/home/me/.local/share");
        assert!(is_installed_data(&data.join("com.maestro.app")));
        assert!(is_installed_data(&data.join("com.maestro.app/daemon")));
        assert!(is_installed_data(&data.join("com.maestro.experimental")));
        assert!(is_installed_data(&data.join("Com.Maestro.App")));
        assert!(!is_installed_data(&data.join("com.maestro.dev62/daemon")));
        assert!(!is_installed_data(Path::new(
            "/src/maestro/.maestro/dev-data"
        )));
    }

    /// The daemon's `workspace_roots` already skipped an empty value; the other copies took it as
    /// home and built paths at the filesystem root.
    #[test]
    fn an_empty_variable_counts_as_unset() {
        assert_eq!(
            first_set([Some(OsString::new()), Some("/home/me".into())]),
            Some(PathBuf::from("/home/me"))
        );
        assert_eq!(
            first_set([Some("/home/first".into()), Some("/home/second".into())]),
            Some(PathBuf::from("/home/first"))
        );
        assert_eq!(first_set([None, Some(OsString::new())]), None);
    }

    #[test]
    fn a_verbatim_share_keeps_its_two_slashes() {
        assert_eq!(
            strip_verbatim(r"\\?\UNC\server\share\p"),
            r"\\server\share\p"
        );
        assert_eq!(strip_verbatim(r"\\?\C:\p"), r"C:\p");
        assert_eq!(strip_verbatim("/home/p"), "/home/p");
    }

    /// The app's `match_project_path` used to strip only `\\?\`, so a project on a share tidied to
    /// `UNC/server/share` there and to `//server/share` in the daemon, and never matched.
    #[test]
    fn a_path_is_tidied_the_same_way_whatever_spelling_it_arrives_in() {
        assert_eq!(tidy_path(r"\\?\UNC\server\share\p\"), "//server/share/p");
        assert_eq!(tidy_path(r"\\?\C:\Users\me\proj\"), "C:/Users/me/proj");
        assert_eq!(tidy_path("/home/me/proj///"), "/home/me/proj");
        assert_eq!(tidy_path("/"), "/");
    }

    #[test]
    fn a_path_is_within_itself_and_its_children_only() {
        let root = "/repo/.maestro/worktrees/session-3";
        assert!(path_is_within(root, root));
        assert!(path_is_within("/repo/.maestro/worktrees/session-3/", root));
        assert!(path_is_within(
            "/repo/.maestro/worktrees/session-3/src",
            root
        ));
        // A prefix that is not a path boundary is a different worktree, not a child.
        assert!(!path_is_within("/repo/.maestro/worktrees/session-30", root));
        assert!(!path_is_within("/repo", root));
        assert!(path_is_within("/home", "/"));
    }

    /// The app's copy compared separators as written, so a session whose directory came back with
    /// backslashes was not within its worktree, and the worktree could be swept from under it.
    #[test]
    fn mixed_separators_match() {
        assert!(path_is_within(
            r"C:\Users\me\maestro\src",
            "C:/Users/me/maestro"
        ));
        assert!(path_is_within(
            r"C:\Users\me\maestro\.maestro\worktrees\session-100",
            r"C:\Users\me\maestro\"
        ));
        assert!(!path_is_within(
            r"C:\Users\me\maestro-server",
            r"C:\Users\me\maestro"
        ));
    }

    /// The other place the copies differed: the app's was case-sensitive on Windows too.
    #[test]
    #[cfg(windows)]
    fn case_does_not_matter_on_windows() {
        assert!(path_is_within(
            r"c:\users\me\Maestro\src-tauri",
            r"C:\Users\me\maestro"
        ));
    }

    #[test]
    #[cfg(not(windows))]
    fn case_matters_elsewhere() {
        assert!(!path_is_within("/srv/Shop/src", "/srv/shop"));
    }
}
