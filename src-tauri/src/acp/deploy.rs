use crate::connectivity::exec_channel::shell_quote;
use crate::connectivity::exec_channel::{cold_spawn, ExecTarget};
use maestro_protocol::command_ext::NoConsoleWindow;
use tauri::{AppHandle, Manager};

const REMOTE_INSTALL_DIR: &str = ".local/bin";
/// What the server is called on every machine it is installed on, per channel so that the stable
/// and experimental apps do not keep replacing each other's.
const SERVER_NAME: &str = maestro_protocol::channel_name!("maestro-server");
const SERVER_NAME_WINDOWS: &str = maestro_protocol::channel_name!("maestro-server", ".exe");

#[derive(Clone, serde::Serialize)]
pub struct DeployStatus {
    pub connection_id: i32,
    pub status: String,
    pub message: Option<String>,
}

pub struct DeployResult {
    pub path: String,
    pub deployed: bool,
}

/// Maps a Rust target triple to the friendly GitHub release asset filename.
/// This is the canonical source of truth for asset naming — used both when
/// constructing download URLs and when naming locally-cached binaries.
pub(crate) fn asset_filename(triple: &str) -> String {
    match triple {
        "x86_64-unknown-linux-gnu" => "maestro-server-linux-x86_64".to_string(),
        "aarch64-unknown-linux-gnu" => "maestro-server-linux-arm64".to_string(),
        "aarch64-apple-darwin" => "maestro-server-macos-arm64".to_string(),
        "x86_64-pc-windows-msvc" => "maestro-server-windows-x86_64.exe".to_string(),
        other => format!("maestro-server-{}", other),
    }
}

/// Maps uname-reported OS and architecture strings to their Rust target triple.
/// For native Windows remotes (PowerShell/cmd default shell), the OS field is "Windows_NT"
/// (reported by the PowerShell probe). For MSYS2/Git Bash on Windows, uname -s returns a
/// string containing "NT" (e.g. "MINGW64_NT-10.0-19041").
fn triple_for_remote(os: &str, arch: &str) -> Result<&'static str, String> {
    match (os, arch) {
        ("Darwin", "arm64") | ("Darwin", "aarch64") => Ok("aarch64-apple-darwin"),
        ("Darwin", other) => Err(format!("Unsupported macOS architecture: {}", other)),
        (os, "x86_64" | "AMD64") if os.contains("NT") => Ok("x86_64-pc-windows-msvc"),
        (os, arch) if os.contains("NT") => {
            Err(format!("Unsupported Windows architecture: {}", arch))
        }
        (_, "x86_64") => Ok("x86_64-unknown-linux-gnu"),
        (_, "aarch64") | (_, "arm64") => Ok("aarch64-unknown-linux-gnu"),
        (_, other) => Err(format!("Unsupported remote architecture: {}", other)),
    }
}

/// Maps a uname-reported architecture string to its Rust Linux target triple.
/// Used for container and WSL remotes, which are always Linux.
fn linux_triple_for_arch(arch: &str) -> Result<&'static str, String> {
    match arch {
        "x86_64" => Ok("x86_64-unknown-linux-gnu"),
        "aarch64" | "arm64" => Ok("aarch64-unknown-linux-gnu"),
        other => Err(format!("Unsupported remote architecture: {}", other)),
    }
}

/// Returns the platform-appropriate binary name for the remote target.
fn remote_binary_name(triple: &str) -> &'static str {
    match triple {
        "x86_64-pc-windows-msvc" => SERVER_NAME_WINDOWS,
        _ => SERVER_NAME,
    }
}

/// Encodes a PowerShell script as a base64 UTF-16LE -EncodedCommand invocation.
/// Avoids all shell-quoting issues regardless of whether the SSH default shell is
/// cmd.exe or PowerShell — base64 contains only alphanumeric characters and +/=.
fn powershell_encoded(script: &str) -> String {
    use base64::Engine;
    let utf16: Vec<u16> = script.encode_utf16().collect();
    let bytes: Vec<u8> = utf16.iter().flat_map(|w| w.to_le_bytes()).collect();
    format!(
        "powershell -EncodedCommand {}",
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    )
}

/// `s` as a single-quoted PowerShell string, which escapes a quote by doubling it.
fn powershell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// Ensure maestro-server exists on remote with the correct version.
/// Downloads the appropriate binary locally if needed, then deploys via SFTP.
/// Returns the absolute path to use for spawning.
///
/// Uses a two-phase probe: Unix first (uname), then a PowerShell fallback for
/// native Windows remotes (PowerShell or cmd.exe as the SSH default shell).
pub async fn ensure_remote_server(
    ssh: &crate::connectivity::ssh::RemoteSshSession,
    app_handle: &AppHandle,
    connection_id: i32,
) -> Result<DeployResult, String> {
    emit_status(app_handle, connection_id, "checking", None);

    // The Unix probe covers Linux, macOS, and MSYS2/Git Bash on Windows.
    // Try both binary names: uname -s is unknown before the probe succeeds, so we
    // cannot know ahead of time whether the Windows .exe variant is installed.
    let unix_probe = format!(
        "printf '%s|||%s|||%s|||%s' \"$(uname -s)\" \"$(uname -m)\" \
         \"$(~/{dir}/{name} --app-version 2>/dev/null \
            || ~/{dir}/{name}.exe --app-version 2>/dev/null \
            || echo MISSING)\" \
         \"$(echo ~)\"",
        dir = REMOTE_INSTALL_DIR,
        name = SERVER_NAME,
    );

    // The PowerShell probe is the fallback for when the Unix one fails entirely
    // (i.e. the SSH default shell is PowerShell or cmd.exe, neither of which has uname).
    // Encoded as base64 UTF-16LE via -EncodedCommand to avoid all shell-quoting issues
    // regardless of whether the outer shell is cmd.exe or PowerShell.
    // $env:PROCESSOR_ARCHITECTURE returns AMD64 (x86-64) or ARM64 on Windows.
    // Backslashes in USERPROFILE are replaced with / so the path is usable as an SFTP path, by
    // string Replace: `-replace` takes a regex, and a lone backslash is not a valid one.
    // The release server is a GUI-subsystem binary, and PowerShell neither waits for one nor
    // captures its output when it is assigned to a variable; piping it into a cmdlet does both.
    let windows_ps_probe = format!(
        "\
        $a=$env:PROCESSOR_ARCHITECTURE; \
        $h=$env:USERPROFILE.Replace([char]92,[char]47); \
        $p=$env:USERPROFILE+[char]92+'.local'+[char]92+'bin'+[char]92+'{SERVER_NAME_WINDOWS}'; \
        $v=if(Test-Path $p){{try{{(& $p --app-version 2>$null | Out-String).Trim()}}catch{{'MISSING'}}}}else{{'MISSING'}}; \
        Write-Output ('Windows_NT|||' + $a + '|||' + $v + '|||' + $h)"
    );

    let (probe_output, is_windows_native) = match ssh.execute_command(&unix_probe).await {
        Ok(output) if output.contains("|||") => (output, false),
        _ => {
            // Direct, not `execute_command`: that one wraps the line in `sh -c`, which a native
            // Windows shell does not have.
            let output = ssh
                .execute_command_direct(&powershell_encoded(&windows_ps_probe))
                .await
                .map_err(|e| format!("Remote probe failed: {}", e))?;
            (output, true)
        }
    };

    let parts: Vec<&str> = probe_output.trim().splitn(4, "|||").collect();
    if parts.len() != 4 {
        return Err(format!("Unexpected probe output: {}", probe_output.trim()));
    }
    let (os, arch, remote_version, home) = (
        parts[0].trim(),
        parts[1].trim(),
        parts[2].trim(),
        parts[3].trim(),
    );

    if home.is_empty() {
        return Err(format!(
            "Remote probe found no home directory: {}",
            probe_output.trim()
        ));
    }
    let remote_triple = triple_for_remote(os, arch)?;
    let binary_name = remote_binary_name(remote_triple);
    let local_version = deployment_version();
    log::debug!(
        "[deploy] ssh {connection_id}: os={os} arch={arch} windows_native={is_windows_native} \
         home={home} remote={remote_version} local={local_version}"
    );

    if remote_version == local_version {
        let abs_path = format!("{}/{}/{}", home, REMOTE_INSTALL_DIR, binary_name);
        emit_status(app_handle, connection_id, "up-to-date", None);
        return Ok(DeployResult {
            path: abs_path,
            deployed: false,
        });
    }

    emit_status(app_handle, connection_id, "deploying", None);

    let local_binary = ensure_remote_binary_local(app_handle, remote_triple).await?;
    let abs_dir = format!("{}/{}", home, REMOTE_INSTALL_DIR);
    let abs_remote_path = format!("{}/{}", abs_dir, binary_name);

    if is_windows_native {
        ssh.execute_command_direct(&powershell_encoded(&format!(
            "New-Item -ItemType Directory -Force -Path {} | Out-Null",
            powershell_quote(&abs_dir)
        )))
        .await
        .map_err(|e| format!("Failed to create remote dir: {}", e))?;

        // Renamed aside rather than removed: a resident daemon holds its own image open, and
        // Windows refuses to delete a running executable but lets it be renamed. The daemon is
        // retired or kept by `attach` afterwards, which is where that decision belongs. The
        // previous `.old` goes first, and may itself still be running, hence SilentlyContinue.
        ssh.execute_command_direct(&powershell_encoded(&format!(
            "if (Test-Path {0}) {{ Remove-Item -Force {1} -ErrorAction SilentlyContinue; Move-Item -Force {0} {1} }}",
            powershell_quote(&abs_remote_path),
            powershell_quote(&format!("{abs_remote_path}.old"))
        )))
        .await
        .map_err(|e| format!("Failed to move existing binary aside: {}", e))?;
    } else {
        ssh.execute_command(&format!("mkdir -p {}", shell_quote(&abs_dir)))
            .await
            .map_err(|e| format!("Failed to create remote dir: {}", e))?;

        // Remove any existing binary before upload. If it's currently running (e.g. an
        // orphaned connection server), Linux's sftp create would return ETXTBSY. Unlinking
        // first lets the kernel keep the inode alive for the running process while freeing
        // the path for the new file.
        ssh.execute_command(&format!("rm -f {}", shell_quote(&abs_remote_path)))
            .await
            .map_err(|e| format!("Failed to remove existing binary: {}", e))?;
    }

    let transfer_id = format!("deploy-maestro-server-{}", connection_id);
    crate::connectivity::ssh::sftp::upload_file(
        ssh,
        &local_binary,
        &abs_remote_path,
        &transfer_id,
        app_handle,
    )
    .await
    .map_err(|e| format!("SFTP upload failed: {}", e))?;
    log::debug!("[deploy] ssh {connection_id}: uploaded {local_version} to {abs_remote_path}");

    if !is_windows_native {
        ssh.execute_command(&format!("chmod +x {}", shell_quote(&abs_remote_path)))
            .await
            .map_err(|e| format!("chmod failed: {}", e))?;
    }

    emit_status(app_handle, connection_id, "deployed", None);

    Ok(DeployResult {
        path: abs_remote_path,
        deployed: true,
    })
}

/// Ensure maestro-server exists inside a WSL distro with the correct version.
/// Returns the absolute Linux path to the binary.
#[cfg(windows)]
pub async fn ensure_wsl_server(
    distro: &str,
    app_handle: &AppHandle,
) -> Result<DeployResult, String> {
    // A stopped distro would otherwise cold-boot inside the probe's 15s budget and blow it, which
    // the user sees as a deploy failure rather than as the distro being asleep.
    crate::connectivity::wsl::ensure_running(distro).await?;
    ensure_linux_server(
        &ExecTarget::Wsl { distro },
        &format!("WSL distro {distro}"),
        app_handle,
    )
    .await
}

/// Ensure maestro-server exists inside a container with the correct version.
/// Returns the absolute Linux path to the binary inside the container.
pub async fn ensure_container_server(
    cli: &crate::connectivity::docker::ContainerCli,
    container_name: &str,
    app_handle: &AppHandle,
) -> Result<DeployResult, String> {
    ensure_linux_server(
        &ExecTarget::Docker {
            cli: *cli,
            container: container_name,
        },
        &format!("container {container_name}"),
        app_handle,
    )
    .await
}

/// Probe a Linux machine this one reaches through a local CLI, a WSL distro or a container, and
/// pipe the server in when its version differs.
///
/// Through `cold_spawn` rather than the exec channel: the binary is far larger than a channel frame,
/// and the channel is served by the very binary being replaced.
async fn ensure_linux_server(
    target: &ExecTarget<'_>,
    label: &str,
    app_handle: &AppHandle,
) -> Result<DeployResult, String> {
    let probe = tokio::time::timeout(
        std::time::Duration::from_secs(15),
        cold_spawn(target, None, "sh", &["-c", &linux_probe_script()], None),
    )
    .await
    .map_err(|_| format!("Probing {label} timed out"))?
    .map_err(|e| format!("Failed to probe {label}: {e}"))?;
    if !probe.success() {
        return Err(format!(
            "Probing {label} failed: {}",
            probe.stderr_string().trim()
        ));
    }
    let text = probe.stdout_string();
    let (home, remote_version, arch) = parse_linux_probe(&text)?;

    let abs_dir = format!("{}/{}", home, REMOTE_INSTALL_DIR);
    let abs_path = format!("{}/{}", abs_dir, SERVER_NAME);
    if remote_version == deployment_version() {
        return Ok(DeployResult {
            path: abs_path,
            deployed: false,
        });
    }

    // Probed rather than assumed: a WSL distro matches the host's architecture, so it is aarch64
    // on Windows-on-ARM. No native ARM64 Windows build ships today, but the x86_64 one runs there
    // under emulation, and deploying an x86_64 server into an aarch64 distro fails at exec time
    // with the message discarded, so the user only sees a handshake timeout. An unrecognised arch
    // is an error rather than an x86_64 guess, for the same reason.
    let triple = linux_triple_for_arch(arch)?;
    let local_binary = ensure_remote_binary_local(app_handle, triple).await?;
    let binary_bytes = tokio::fs::read(&local_binary)
        .await
        .map_err(|e| format!("Cannot read cached binary: {}", e))?;

    let install = tokio::time::timeout(
        std::time::Duration::from_secs(60),
        cold_spawn(
            target,
            None,
            "sh",
            &["-c", &linux_install_script(&abs_dir, &abs_path)],
            Some(binary_bytes),
        ),
    )
    .await
    .map_err(|_| format!("Deploying to {label} timed out"))?
    .map_err(|e| format!("Deploying to {label} failed: {e}"))?;
    if !install.success() {
        return Err(format!(
            "Deploying to {label} failed (exit {}): {}",
            install.exit_code,
            install.stderr_string().trim()
        ));
    }

    Ok(DeployResult {
        path: abs_path,
        deployed: true,
    })
}

/// Prints `home|||version|||arch`, the version being `MISSING` when no server is installed.
fn linux_probe_script() -> String {
    format!(
        "printf '%s|||%s|||%s' \"$HOME\" \"$(\"$HOME\"/{}/{} --app-version 2>/dev/null || echo MISSING)\" \"$(uname -m)\"",
        REMOTE_INSTALL_DIR, SERVER_NAME
    )
}

fn parse_linux_probe(text: &str) -> Result<(&str, &str, &str), String> {
    match text.trim().splitn(3, "|||").collect::<Vec<_>>()[..] {
        [home, version, arch] => Ok((home.trim(), version.trim(), arch.trim())),
        _ => Err(format!("Unexpected probe output: {}", text.trim())),
    }
}

/// Writes stdin to `path` as an executable.
///
/// `rm -f` before writing: the destination can be a symlink left by a previous Linux-side install
/// (dangling once its target cache is deleted, which makes `cat >` fail with "Directory
/// nonexistent"), and unlinking first also avoids ETXTBSY when a running server still holds the old
/// inode.
fn linux_install_script(dir: &str, path: &str) -> String {
    let (dir, path) = (shell_quote(dir), shell_quote(path));
    format!("mkdir -p {dir} && rm -f {path} && cat > {path} && chmod +x {path}")
}

/// Ensure the native platform maestro-server binary is cached in the app data dir.
/// Downloads from GitHub releases if absent or version-mismatched.
/// Also installs a well-known symlink (Unix) or copy (Windows) at ~/.local/bin/maestro-server
/// so agent subprocesses can resolve it via PATH.
/// Called during preflight for local connections and as fallback in open_local_transport.
pub async fn ensure_local_server(app_handle: &AppHandle) -> Result<std::path::PathBuf, String> {
    let cached = ensure_cached_binary(app_handle, crate::acp::HOST_TRIPLE, Some(0)).await?;
    if let Err(e) = install_local_link(&cached).await {
        log::warn!(
            "Warning: failed to install ~/.local/bin/{SERVER_NAME}: {}",
            e
        );
    }
    Ok(cached)
}

/// Install a well-known entry at ~/.local/bin/maestro-server pointing to the cached binary.
/// On Unix: symlink. On Windows: rename-old + copy + delete-old.
/// Non-fatal — callers log the error and continue.
async fn install_local_link(src: &std::path::Path) -> Result<(), String> {
    let home = maestro_protocol::paths::home_dir()?;
    let bin_dir = home.join(".local").join("bin");
    tokio::fs::create_dir_all(&bin_dir)
        .await
        .map_err(|e| format!("Cannot create ~/.local/bin: {}", e))?;

    #[cfg(unix)]
    {
        let dest = bin_dir.join(SERVER_NAME);
        // Remove stale symlink or file before recreating.
        let _ = tokio::fs::remove_file(&dest).await;
        tokio::fs::symlink(src, &dest)
            .await
            .map_err(|e| format!("Failed to create symlink ~/.local/bin/{SERVER_NAME}: {}", e))?;
    }

    #[cfg(windows)]
    {
        let dest = bin_dir.join(SERVER_NAME_WINDOWS);
        let old = bin_dir.join(format!("{SERVER_NAME_WINDOWS}.old"));
        // Rename existing binary aside first so Windows doesn't block overwrite of a running file.
        let _ = tokio::fs::rename(&dest, &old).await;
        tokio::fs::copy(src, &dest).await.map_err(|e| {
            format!(
                "Failed to copy {SERVER_NAME_WINDOWS} to ~/.local/bin: {}",
                e
            )
        })?;
        // Clean up the old copy; ignore failure — it may still be in use by a running process.
        let _ = tokio::fs::remove_file(&old).await;
    }

    Ok(())
}

/// Ensure the maestro-server binary for the given triple is cached in the app data dir.
/// Downloads from GitHub releases if absent or version-mismatched.
/// Used as the local staging binary before SSH or WSL deployment.
async fn ensure_remote_binary_local(
    app_handle: &AppHandle,
    triple: &str,
) -> Result<std::path::PathBuf, String> {
    ensure_cached_binary(app_handle, triple, None).await
}

/// Core ensure logic: check version of the cached binary for `triple`, download if needed.
/// `emit_connection_id` is `Some(id)` to emit deploy-status events (local preflight),
/// or `None` for silent background downloads (SSH/WSL staging).
async fn ensure_cached_binary(
    app_handle: &AppHandle,
    triple: &str,
    emit_connection_id: Option<i32>,
) -> Result<std::path::PathBuf, String> {
    let dest = cached_binary_path(app_handle, triple)?;
    let local_version = deployment_version();

    if let Some(parent) = dest.parent() {
        sweep_stale_binaries(parent).await;
    }

    if let Some(id) = emit_connection_id {
        emit_status(app_handle, id, "checking", None);
    }

    if dest.exists() {
        if let Some(cached_version) = check_cached_version(&dest).await {
            if cached_version == local_version {
                if let Some(id) = emit_connection_id {
                    emit_status(app_handle, id, "up-to-date", None);
                }
                return Ok(dest);
            }
        }
    }

    if let Some(id) = emit_connection_id {
        emit_status(app_handle, id, "deploying", None);
    }
    download_server_binary(triple, &dest).await?;
    if let Some(id) = emit_connection_id {
        emit_status(app_handle, id, "deployed", None);
    }

    Ok(dest)
}

fn deployment_version() -> String {
    format!(
        "{}-protocol-{}",
        env!("CARGO_PKG_VERSION"),
        maestro_protocol::PROTOCOL_VERSION
    )
}

fn cached_binary_path(app_handle: &AppHandle, triple: &str) -> Result<std::path::PathBuf, String> {
    // The state's directory, not the OS one: `MAESTRO_DATA_DIR` moves only the former, and a
    // development build must not replace the binary the installed app runs.
    let dir = app_handle
        .state::<std::sync::Arc<crate::core::AppState>>()
        .app_data_dir
        .join("bin");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create server cache dir: {}", e))?;
    Ok(dir.join(asset_filename(triple)))
}

async fn check_cached_version(path: &std::path::Path) -> Option<String> {
    let output = tokio::process::Command::new(path)
        .arg("--app-version")
        .no_console_window()
        .output()
        .await
        .ok()?;
    if output.status.success() {
        Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        None
    }
}

/// A unique `<file_name>.old-<nanos>` sibling of `path`. Appended to the whole file name rather
/// than built with `with_extension`, which would eat the `.exe`.
fn stale_sibling(path: &std::path::Path) -> Result<std::path::PathBuf, String> {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| format!("Cannot derive a sibling name for {}", path.display()))?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0);
    Ok(path.with_file_name(format!("{}.old-{}", name, nanos)))
}

/// Move `tmp` into place at `dest`, tolerating a `dest` that a running process still holds open.
///
/// Windows refuses to overwrite the image of a running process, so an orphaned maestro-server —
/// left by a crash, or by the installer killing the app mid-update — makes the plain rename fail
/// with `ERROR_ACCESS_DENIED`. That stranded the user on the previous binary, which the updated
/// app cannot talk to, and no later attempt could recover because the orphan outlives them all.
/// Renaming a running image *is* permitted, so the old binary is moved aside and the new one
/// takes its name. Deleting the aside copy only succeeds once the process holding it exits, which
/// is why that failing is not an error here — `sweep_stale_binaries` reclaims it on a later run.
///
/// Deliberately not gated on `cfg(windows)`: on Unix the first rename replaces a running binary
/// happily, so the fallback is simply never reached and one code path is less than two.
async fn install_binary_at(tmp: &std::path::Path, dest: &std::path::Path) -> Result<(), String> {
    let blocked = match tokio::fs::rename(tmp, dest).await {
        Ok(()) => return Ok(()),
        Err(error) => error,
    };

    let aside = stale_sibling(dest)?;
    if let Err(error) = tokio::fs::rename(dest, &aside).await {
        discard_temp_download(tmp).await;
        return Err(format!(
            "Failed to install {}: {} (moving the old one aside also failed: {}). \
             A running maestro-server is still holding it — quit Maestro and try again.",
            dest.display(),
            blocked,
            error
        ));
    }

    match tokio::fs::rename(tmp, dest).await {
        Ok(()) => {
            if let Err(error) = tokio::fs::remove_file(&aside).await {
                log::debug!(
                    "[deploy] {} is still in use, sweeping it on a later run: {}",
                    aside.display(),
                    error
                );
            }
            Ok(())
        }
        Err(error) => {
            // Put the old binary back rather than leaving nothing at all at dest.
            if let Err(restore) = tokio::fs::rename(&aside, dest).await {
                log::warn!(
                    "[deploy] could not restore {} after a failed install: {}",
                    dest.display(),
                    restore
                );
            }
            discard_temp_download(tmp).await;
            Err(format!("Failed to install {}: {}", dest.display(), error))
        }
    }
}

async fn discard_temp_download(tmp: &std::path::Path) {
    if let Err(error) = tokio::fs::remove_file(tmp).await {
        log::debug!(
            "[deploy] could not remove the partial download {}: {}",
            tmp.display(),
            error
        );
    }
}

/// Remove binaries that [`install_binary_at`] moved aside on an earlier run.
///
/// Best effort: an `.old-` file whose process is still alive cannot be deleted yet, which is the
/// expected case rather than a problem, so failures are logged at `debug` and the sweep goes on.
/// `.download-tmp` files are deliberately left alone — their names are fixed per triple, so the
/// next download overwrites them, and deleting one here could pull it out from under a concurrent
/// `ensure_cached_binary` for a different triple.
async fn sweep_stale_binaries(dir: &std::path::Path) {
    let mut entries = match tokio::fs::read_dir(dir).await {
        Ok(entries) => entries,
        Err(error) => {
            log::debug!(
                "[deploy] cannot scan {} for stale binaries: {}",
                dir.display(),
                error
            );
            return;
        }
    };

    loop {
        match entries.next_entry().await {
            Ok(Some(entry)) => {
                let file_name = entry.file_name();
                let is_stale = file_name
                    .to_str()
                    .is_some_and(|name| name.contains(".old-"));
                if !is_stale {
                    continue;
                }
                if let Err(error) = tokio::fs::remove_file(entry.path()).await {
                    log::debug!(
                        "[deploy] stale binary {} not removed yet: {}",
                        entry.path().display(),
                        error
                    );
                }
            }
            Ok(None) => break,
            Err(error) => {
                log::debug!(
                    "[deploy] stale binary scan of {} ended early: {}",
                    dir.display(),
                    error
                );
                break;
            }
        }
    }
}

async fn download_server_binary(triple: &str, dest: &std::path::Path) -> Result<(), String> {
    let version = env!("CARGO_PKG_VERSION");
    let filename = asset_filename(triple);
    let url = format!(
        "https://github.com/emdgroup/maestro/releases/download/v{}/{}",
        version, filename
    );

    let response = reqwest::get(&url)
        .await
        .map_err(|e| format!("Download request failed for {}: {}", url, e))?;

    if !response.status().is_success() {
        return Err(format!(
            "Download returned HTTP {} for {}",
            response.status(),
            url
        ));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Download read failed: {}", e))?;

    // Write to a temp path then rename atomically to avoid a partial binary at dest.
    let tmp_path = dest.with_extension("download-tmp");
    tokio::fs::write(&tmp_path, &bytes)
        .await
        .map_err(|e| format!("Failed to write binary to temp file: {}", e))?;
    install_binary_at(&tmp_path, dest).await?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(dest, std::fs::Permissions::from_mode(0o755))
            .await
            .map_err(|e| format!("Failed to set executable permission: {}", e))?;
    }

    Ok(())
}

fn emit_status(app_handle: &AppHandle, connection_id: i32, status: &str, message: Option<String>) {
    crate::core::emit_or_log(
        app_handle,
        "maestro-server://deploy-status",
        DeployStatus {
            connection_id,
            status: status.to_string(),
            message,
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};

    /// A home directory is the user's to name, and a space or a quote in it used to split or end
    /// the path the deploy commands were given.
    #[test]
    fn deploy_commands_quote_every_path() {
        assert_eq!(
            linux_install_script("/home/o'neil x/.local/bin", "/home/o'neil x/.local/bin/m"),
            "mkdir -p '/home/o'\\''neil x/.local/bin' && rm -f '/home/o'\\''neil x/.local/bin/m' \
             && cat > '/home/o'\\''neil x/.local/bin/m' && chmod +x '/home/o'\\''neil x/.local/bin/m'"
        );
        assert_eq!(
            powershell_quote("C:/Users/O'Brien/.local/bin"),
            "'C:/Users/O''Brien/.local/bin'"
        );
    }

    #[test]
    fn the_linux_probe_reads_home_version_and_arch() {
        assert_eq!(
            parse_linux_probe("/home/a b|||MISSING|||aarch64\n"),
            Ok(("/home/a b", "MISSING", "aarch64"))
        );
        assert!(parse_linux_probe("wsl: no such distro").is_err());
        assert!(linux_probe_script()
            .contains(&format!("\"$HOME\"/.local/bin/{SERVER_NAME} --app-version")));
    }

    /// The PowerShell probe reports the architecture as Windows names it, not as `uname` does.
    #[test]
    fn a_native_windows_probe_maps_to_the_windows_build() {
        assert_eq!(
            triple_for_remote("Windows_NT", "AMD64"),
            Ok("x86_64-pc-windows-msvc")
        );
    }

    fn write(path: &Path, contents: &str) {
        std::fs::write(path, contents).expect("test file should be writable");
    }

    fn siblings_ending_in_old(dir: &Path) -> Vec<PathBuf> {
        std::fs::read_dir(dir)
            .expect("test dir should be readable")
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.contains(".old-"))
            })
            .collect()
    }

    #[tokio::test]
    async fn a_free_destination_is_replaced_outright() {
        let dir = tempfile::tempdir().expect("tempdir");
        let dest = dir.path().join("maestro-server.exe");
        let tmp = dir.path().join("maestro-server.download-tmp");
        write(&dest, "old");
        write(&tmp, "new");

        install_binary_at(&tmp, &dest).await.expect("install");

        assert_eq!(std::fs::read_to_string(&dest).unwrap(), "new");
        assert!(!tmp.exists(), "the temp file should have been consumed");
        assert!(
            siblings_ending_in_old(dir.path()).is_empty(),
            "no aside copy is needed when the destination is free"
        );
    }

    #[tokio::test]
    async fn the_sweep_reclaims_aside_copies_and_leaves_the_binary() {
        let dir = tempfile::tempdir().expect("tempdir");
        let dest = dir.path().join("maestro-server.exe");
        let stale = stale_sibling(&dest).expect("sibling name");
        let partial = dir.path().join("maestro-server.download-tmp");
        write(&dest, "live");
        write(&stale, "orphaned");
        write(&partial, "half a download");

        sweep_stale_binaries(dir.path()).await;

        assert!(!stale.exists(), "the aside copy should be gone");
        assert!(dest.exists(), "the live binary must survive the sweep");
        assert!(
            partial.exists(),
            "a .download-tmp may belong to a concurrent download and is left alone"
        );
    }

    /// The bug this whole path exists for: Windows will not let a running process's image be
    /// overwritten, so the plain rename fails and the binary can never be updated. `ping.exe`
    /// stands in for an orphaned maestro-server — any live process holding the destination
    /// reproduces it.
    #[cfg(windows)]
    #[tokio::test]
    async fn a_destination_held_by_a_running_process_is_still_replaced() {
        let system_root = match std::env::var("SystemRoot") {
            Ok(root) => root,
            Err(_) => return,
        };
        let source = PathBuf::from(system_root).join("System32").join("PING.EXE");
        if !source.exists() {
            return;
        }

        let dir = tempfile::tempdir().expect("tempdir");
        let dest = dir.path().join("maestro-server.exe");
        std::fs::copy(&source, &dest).expect("copy ping.exe into place");
        let tmp = dir.path().join("maestro-server.download-tmp");
        write(&tmp, "the new build");

        let mut holder = tokio::process::Command::new(&dest)
            .args(["-n", "30", "127.0.0.1"])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .kill_on_drop(true)
            .no_console_window()
            .spawn()
            .expect("spawn the process holding the destination");

        // Without the fallback in install_binary_at this is where the update fails.
        assert!(
            tokio::fs::rename(&tmp, &dest).await.is_err(),
            "a running image must not be overwritable, or this test proves nothing"
        );

        install_binary_at(&tmp, &dest)
            .await
            .expect("install should route around the lock");
        assert_eq!(std::fs::read_to_string(&dest).unwrap(), "the new build");
        assert_eq!(
            siblings_ending_in_old(dir.path()).len(),
            1,
            "the held binary should have been moved aside, not deleted"
        );

        holder.kill().await.expect("kill the holder");
        sweep_stale_binaries(dir.path()).await;
        assert!(
            siblings_ending_in_old(dir.path()).is_empty(),
            "the aside copy is reclaimed once nothing holds it"
        );
    }
}
