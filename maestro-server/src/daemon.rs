//! Resident mode, and the relay that reaches it.
//!
//! `maestro-server daemon` is one server per machine, distro or container, outliving the app that
//! started it so an agent session survives the window closing. `maestro-server attach` is what the
//! app actually spawns: a byte relay from its own stdin and stdout to the daemon's loopback socket,
//! which is why none of the four transports the host already has — local child, SSH exec channel,
//! `wsl.exe`, `docker exec` — needed changing to reach it.
//!
//! ```text
//! app ──spawns child──▶ maestro-server attach ──TCP loopback + token──▶ maestro-server daemon
//!                       (dies with the app)                             (resident)
//! ```
//!
//! Two files in the daemon directory decide whether a daemon is alive here. `lock` is held open by
//! the running daemon for its whole life, so the OS releases it on death; `runtime.json` says how
//! to reach it. The lock is the authority: a killed daemon leaves its runtime file behind pointing
//! at a dead port, and only the lock can tell that apart from a live one.

use fs2::FileExt;
use maestro_protocol::{DAEMON_DIR_ENV, PROTOCOL_VERSION, SERVER_BUSY_ERROR};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};

/// Fallback daemon directory, relative to the home directory of the user the server runs as.
///
/// Per channel: a daemon only serves its own build, and the stable one cannot open databases the
/// experimental one has migrated.
pub const DAEMON_DIR_DEFAULT: &str = maestro_protocol::channel_name!(".maestro/daemon");
/// Held open by the running daemon for as long as it lives.
///
/// The lock, not the runtime file, is what answers "is a daemon alive here": a killed process
/// leaves its runtime file behind pointing at a dead port, but the OS releases its lock.
pub const DAEMON_LOCK_FILE: &str = "lock";
/// Where a running daemon publishes how to reach it. See [`DaemonRuntime`].
pub const DAEMON_RUNTIME_FILE: &str = "runtime.json";

/// What a running daemon publishes about itself, written once at startup.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DaemonRuntime {
    /// Loopback port the daemon accepts client connections on.
    pub port: u16,
    /// Secret a client must present as its first line. Any local process can reach the port, so
    /// this is the only thing deciding whether a connection is answered.
    pub token: String,
    /// `CARGO_PKG_VERSION` of the daemon binary.
    pub version: String,
    /// Protocol the daemon speaks. A client of a different one kills it and starts its own.
    pub protocol_version: u32,
    pub pid: u32,
}

/// What a daemon answers to a `STATUS` line: whether retiring it would cost anybody anything.
///
/// Asked by an `attach` from another build before it replaces the daemon, so it is read as one
/// JSON line before any framing and must stay readable across protocol versions. Add fields with
/// `#[serde(default)]` only.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct DaemonActivity {
    /// A Maestro window is connected to it right now.
    pub client_attached: bool,
    /// A session is mid-turn, which includes one waiting on a permission prompt and every
    /// automation run still going.
    pub turn_active: bool,
}

/// Sent by a client after its token to say what it wants. Read as plain lines before any framing,
/// so it keeps working against a daemon speaking a protocol version this binary does not.
const MODE_ATTACH: &str = "ATTACH";
const MODE_SHUTDOWN: &str = "SHUTDOWN";
/// Answered with one [`DaemonActivity`] JSON line, then the connection closes.
const MODE_STATUS: &str = "STATUS";

/// How long to wait for a daemon we asked to exit to release its lock.
const SHUTDOWN_WAIT: Duration = Duration::from_secs(5);
/// How long to wait for a daemon we just started to publish its runtime file.
const STARTUP_WAIT: Duration = Duration::from_secs(10);
/// How long a daemon from another build has to say whether it is in use. One that cannot answer
/// in time is treated as busy: asking the user is recoverable, ending their sessions is not.
const STATUS_WAIT: Duration = Duration::from_secs(2);

/// The daemon directory this process was started with. See [`claim_dir`].
static CLAIMED_DIR: std::sync::OnceLock<Result<PathBuf, String>> = std::sync::OnceLock::new();

/// Read the daemon directory once, then drop it from the environment.
///
/// Everything this process starts inherits its environment: agents, their terminals, loop checks.
/// A development `maestro-server` run from one of those would take the variable as its own, open
/// this daemon's databases and migrate them past what this build can read.
///
/// Called before any runtime exists, so nothing else is reading the environment.
pub(crate) fn claim_dir() {
    CLAIMED_DIR.get_or_init(read_dir);
    std::env::remove_var(DAEMON_DIR_ENV);
}

/// Where the lock and runtime files live, as claimed at startup.
pub(crate) fn dir() -> Result<PathBuf, String> {
    CLAIMED_DIR.get().cloned().unwrap_or_else(read_dir)
}

/// Where the environment says the lock and runtime files live.
///
/// The host sets `MAESTRO_DAEMON_DIR` for a local connection so a development build pointed at its
/// own `MAESTRO_DATA_DIR` gets its own daemon instead of contending with the installed app. On a
/// remote machine there is no such directory and the home-relative default applies, which means
/// one daemon per machine and channel, whichever build reached it.
fn read_dir() -> Result<PathBuf, String> {
    if let Some(custom) = std::env::var(DAEMON_DIR_ENV)
        .ok()
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
    {
        maestro_protocol::paths::refuse_installed_data(&custom)?;
        return Ok(custom);
    }
    Ok(maestro_protocol::paths::home_dir()?.join(DAEMON_DIR_DEFAULT))
}

fn read_runtime(dir: &Path) -> Option<DaemonRuntime> {
    let bytes = std::fs::read(dir.join(DAEMON_RUNTIME_FILE)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Open the lock file, creating the directory if needed.
fn open_lock(dir: &Path) -> Result<std::fs::File, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("{} is unusable: {e}", dir.display()))?;
    std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(DAEMON_LOCK_FILE))
        .map_err(|e| format!("cannot open daemon lock: {e}"))
}

/// True while a daemon holds the lock.
///
/// Taking the lock and immediately dropping it is the only portable way to ask, and it is safe:
/// a caller that wins the race here is about to start a daemon that takes it properly, and one
/// that loses learns exactly what it needed to know.
fn daemon_is_running(lock: &std::fs::File) -> bool {
    match lock.try_lock_exclusive() {
        Ok(()) => {
            if let Err(e) = fs2::FileExt::unlock(lock) {
                crate::send_diag(
                    "warn",
                    format!("[daemon] could not release the probe lock: {e}"),
                );
            }
            false
        }
        Err(_) => true,
    }
}

// --- daemon mode ---

/// Run as the resident server. Returns as soon as another daemon already holds the lock.
pub(crate) async fn run_daemon() -> Result<(), String> {
    let dir = dir()?;
    let lock = open_lock(&dir)?;
    if lock.try_lock_exclusive().is_err() {
        // Lost the race. The winner's runtime file is what clients will use.
        return Ok(());
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("cannot bind daemon listener: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("cannot read daemon port: {e}"))?
        .port();
    let token = uuid::Uuid::new_v4().to_string();

    write_runtime(
        &dir,
        &DaemonRuntime {
            port,
            token: token.clone(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            protocol_version: PROTOCOL_VERSION,
            pid: std::process::id(),
        },
    )?;

    let result = crate::run_resident(listener, token).await;

    // Best effort: a crash leaves this behind, which is exactly why the lock and not this file is
    // what says whether a daemon is alive.
    if let Err(e) = std::fs::remove_file(dir.join(DAEMON_RUNTIME_FILE)) {
        if e.kind() != std::io::ErrorKind::NotFound {
            crate::send_diag(
                "warn",
                format!("[daemon] could not clear the runtime file: {e}"),
            );
        }
    }
    drop(lock);
    result
}

/// Publish the runtime file, writing beside it and renaming so a client never reads half of one.
fn write_runtime(dir: &Path, runtime: &DaemonRuntime) -> Result<(), String> {
    let body =
        serde_json::to_vec_pretty(runtime).map_err(|e| format!("cannot encode runtime: {e}"))?;
    let tmp = dir.join(format!("{DAEMON_RUNTIME_FILE}.{}", std::process::id()));
    std::fs::write(&tmp, &body).map_err(|e| format!("cannot write runtime file: {e}"))?;
    std::fs::rename(&tmp, dir.join(DAEMON_RUNTIME_FILE))
        .map_err(|e| format!("cannot publish runtime file: {e}"))
}

/// Serve one connection for as long as it stays open.
///
/// Every connection gets a task of its own, so a `STATUS` or `SHUTDOWN` from another build is
/// answered while a window is attached, and so is every other window: each Maestro window on this
/// machine attaches at once, and the sink routes each its own traffic.
///
/// Returns `true` when the client asked the daemon to shut down. Everything else — a bad token, a
/// protocol mismatch, a dropped connection — returns `false`, because none of them is a reason for
/// a resident server to stop serving the sessions it is already running.
pub(crate) async fn serve_client(
    stream: TcpStream,
    token: &str,
    sink: &crate::ClientOut,
    msg_tx: &tokio::sync::mpsc::Sender<crate::Inbound>,
) -> bool {
    let (read_half, mut write_half) = stream.into_split();
    let mut reader = BufReader::new(read_half);

    let mut line = String::new();
    if reader.read_line(&mut line).await.is_err() || line.trim() != token {
        crate::send_diag("warn", "[daemon] rejected a client with a bad token");
        return false;
    }
    line.clear();
    if reader.read_line(&mut line).await.is_err() {
        return false;
    }
    match line.trim() {
        MODE_SHUTDOWN => {
            crate::send_diag("info", "[daemon] shutdown requested by a client");
            true
        }
        MODE_STATUS => {
            let activity = DaemonActivity {
                client_attached: sink.lock().await.is_attached(),
                turn_active: crate::sessions::any_turn_active(),
            };
            let body = serde_json::to_string(&activity).unwrap_or_default();
            if let Err(e) = write_half.write_all(format!("{body}\n").as_bytes()).await {
                crate::send_diag("debug", format!("[daemon] could not answer STATUS: {e}"));
            }
            false
        }
        MODE_ATTACH => {
            serve_attached(reader, write_half, sink, msg_tx).await;
            false
        }
        other => {
            crate::send_diag("warn", format!("[daemon] unknown client mode {other:?}"));
            false
        }
    }
}

/// Handshake with an attaching client, then relay its messages to the server loop until it goes.
async fn serve_attached(
    mut reader: BufReader<tokio::net::tcp::OwnedReadHalf>,
    mut write_half: tokio::net::tcp::OwnedWriteHalf,
    sink: &crate::ClientOut,
    msg_tx: &tokio::sync::mpsc::Sender<crate::Inbound>,
) {
    // Handshake before the sink is attached, so a client of the wrong protocol version never
    // receives a byte of session traffic.
    let first = match read_framed(&mut reader).await {
        Ok(msg) => msg,
        Err(_) => return,
    };
    let client_version = match first {
        maestro_protocol::ServerRequest::Handshake(req) => req.protocol_version,
        _ => {
            reject(
                &mut write_half,
                "expected Handshake as first message".to_string(),
            )
            .await;
            return;
        }
    };
    if client_version != PROTOCOL_VERSION {
        reject(
            &mut write_half,
            format!(
                "protocol version mismatch: server={PROTOCOL_VERSION}, client={client_version}"
            ),
        )
        .await;
        return;
    }
    if write_framed(
        &mut write_half,
        &maestro_protocol::ServerResponse::HandshakeOk(maestro_protocol::HandshakeResponse {
            protocol_version: PROTOCOL_VERSION,
        }),
    )
    .await
    .is_err()
    {
        return;
    }

    let id = sink.lock().await.attach(Box::new(write_half)).await;
    let route = crate::client_sink::ClientSink::for_client(sink, id).await;
    crate::send_diag("info", format!("[daemon] client {id} attached"));

    loop {
        // Converted before the match so nothing from the protocol's boxed error, which is not
        // `Send`, is alive across the send below — this whole loop runs in a spawned task.
        let read = maestro_protocol::read_message_with_id(&mut reader)
            .await
            .map_err(|e| e.to_string());
        match read {
            Ok((request_id, msg)) => {
                // Anything at all, `Pong` included, is proof of life for the project lock.
                sink.lock().await.touch(id).await;
                // Before it is handled, so the session's answer already knows where to go. This
                // is also how a window takes over a session another one started, or adopts one.
                // Not an answer to a host tool: a shared prompt call is answered by whichever
                // window it was sent to, held or not, and that must not move the session.
                let answer = matches!(msg, maestro_protocol::ServerRequest::HostToolResult(_));
                if let Some(session_id) = msg.session_id().filter(|_| !answer) {
                    sink.lock().await.claim(id, session_id).await;
                }
                if msg_tx
                    .send(Ok((msg, Some(route.clone()), request_id)))
                    .await
                    .is_err()
                {
                    break;
                }
            }
            // The client is gone, or sent something unreadable. Either way this connection is
            // over; the sessions it started are not.
            Err(_) => break,
        }
    }
    sink.lock().await.detach(id).await;
    crate::send_diag("info", format!("[daemon] client {id} detached"));
}

/// Tell a client why it is being turned away, then let the caller drop the connection.
///
/// A client that cannot even be told this is one that has already gone, so the failure is
/// recorded and nothing else is done about it.
async fn reject<W: tokio::io::AsyncWrite + Unpin>(writer: &mut W, message: String) {
    crate::send_diag("warn", format!("[daemon] rejected a client: {message}"));
    if let Err(e) = write_framed(writer, &crate::helpers::error_response(message)).await {
        crate::send_diag(
            "debug",
            format!("[daemon] could not send the rejection: {e}"),
        );
    }
}

/// `read_message` with its boxed error flattened to a `String`.
///
/// The protocol's error type is not `Send`, and every caller here runs inside a spawned task, so
/// it must not survive the call.
async fn read_framed<M: maestro_protocol::Message, R: tokio::io::AsyncRead + Unpin>(
    reader: &mut R,
) -> Result<M, String> {
    maestro_protocol::read_message(reader)
        .await
        .map_err(|e| e.to_string())
}

async fn write_framed<M: maestro_protocol::Message, W: tokio::io::AsyncWrite + Unpin>(
    writer: &mut W,
    msg: &M,
) -> Result<(), String> {
    let mut buf: Vec<u8> = Vec::new();
    maestro_protocol::write_message(&mut buf, msg)
        .await
        .map_err(|e| e.to_string())?;
    writer.write_all(&buf).await.map_err(|e| e.to_string())?;
    writer.flush().await.map_err(|e| e.to_string())
}

// --- attach mode ---

/// Relay this process's stdin and stdout to the daemon, starting it if it is not running.
///
/// Reconnects with backoff when the daemon dies under us: a resident process that goes away is a
/// failure the app should survive, and the next connection starts a fresh daemon. Ends when our
/// own stdin closes, which is the app telling us it is done.
///
/// `--replace` retires a busy daemon from another build instead of refusing. It applies to the
/// first connection only: the user agreed to replace what was running then, not whatever a
/// reconnect finds later.
pub(crate) async fn run_attach() -> Result<(), String> {
    let dir = dir()?;
    let replace = std::env::args().any(|arg| arg == "--replace");
    let mut first = true;
    let mut backoff = Duration::from_secs(1);

    loop {
        let stream = match connect(&dir, first && replace).await {
            Ok(stream) => stream,
            Err(e) => {
                // The app is waiting on a handshake answer, and the stderr this would otherwise go
                // to is discarded, so this is the only way it can show the user why.
                if first {
                    let _ = write_framed(
                        &mut tokio::io::stdout(),
                        &crate::helpers::error_response(e.clone()),
                    )
                    .await;
                }
                return Err(e);
            }
        };
        first = false;
        let (mut read_half, mut write_half) = stream.into_split();
        let mut stdin = tokio::io::stdin();
        let mut stdout = tokio::io::stdout();

        let up = async {
            tokio::io::copy(&mut stdin, &mut write_half).await.ok();
        };
        let down = async {
            tokio::io::copy(&mut read_half, &mut stdout).await.ok();
        };

        tokio::select! {
            // Our stdin closed: the app is gone and so are we. The daemon keeps running.
            _ = up => return Ok(()),
            // The daemon went away. Reconnect, which starts a new one if needed.
            _ = down => {}
        }

        if stopped_on_purpose(&dir).await {
            // Asked to stop, by the user or by an update. Starting another would undo exactly
            // that, so the app is told the way it is told of any server ending: the pipe closes.
            return Ok(());
        }

        tokio::time::sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(30));
    }
}

/// Whether a daemon that just dropped us exited cleanly rather than crashed.
///
/// A clean exit clears its runtime file before releasing the lock; a crash releases the lock and
/// leaves the file. A daemon still holding the lock after the wait is alive and merely dropped
/// this connection, which is a reason to reconnect, not to stop.
async fn stopped_on_purpose(dir: &Path) -> bool {
    let Ok(lock) = open_lock(dir) else {
        return false;
    };
    wait_for(SHUTDOWN_WAIT, || !daemon_is_running(&lock))
        .await
        .is_ok()
        && read_runtime(dir).is_none()
}

/// Connect to the daemon for this environment, starting or replacing it as needed.
///
/// A daemon from another build is replaced without asking only when nothing would be lost: no
/// window attached to it and no turn in flight. Otherwise the answer is a [`SERVER_BUSY_ERROR`]
/// unless `replace` says the user has already agreed.
async fn connect(dir: &Path, replace: bool) -> Result<TcpStream, String> {
    let lock = open_lock(dir)?;

    if daemon_is_running(&lock) {
        match read_runtime(dir) {
            Some(runtime)
                if runtime.version == env!("CARGO_PKG_VERSION")
                    && runtime.protocol_version == PROTOCOL_VERSION =>
            {
                return open(runtime.port, &runtime.token, MODE_ATTACH).await;
            }
            // A daemon from another build of Maestro. Retire it and start ours: two servers on one
            // machine cannot both hold the lock, and the sessions it carries are not ours to
            // resume across a protocol change anyway.
            Some(runtime) => {
                if !replace {
                    if let Some(reason) = busy_reason(&runtime).await {
                        return Err(format!(
                            "{SERVER_BUSY_ERROR}: maestro-server {} is running on this machine and {reason}",
                            runtime.version
                        ));
                    }
                }
                // A daemon whose port no longer answers is one already on its way out, so the
                // wait below is the real test either way.
                if let Err(e) = open(runtime.port, &runtime.token, MODE_SHUTDOWN).await {
                    crate::send_diag(
                        "debug",
                        format!("[attach] could not ask the old daemon to stop: {e}"),
                    );
                }
                wait_for(SHUTDOWN_WAIT, || !daemon_is_running(&lock))
                    .await
                    .map_err(|_| {
                        format!(
                            "a maestro-server {} is running and did not stop when asked",
                            runtime.version
                        )
                    })?;
            }
            // The lock is held but nothing published a runtime file. A daemon is mid-startup;
            // waiting is cheaper than fighting it.
            None => {
                wait_for(STARTUP_WAIT, || read_runtime(dir).is_some())
                    .await
                    .map_err(|_| {
                        "a maestro-server started but never became reachable".to_string()
                    })?;
            }
        }
    }

    // A daemon that was killed rather than stopped leaves its runtime file behind, and a file that
    // already exists satisfies the wait below at once — pointing at a port nobody listens on. The
    // app's handshake timed out on that every time a daemon had been killed, and the retry then
    // found the file the new daemon had written meanwhile. Waiting for a different token rather
    // than deleting the stale file: another attach may have started a daemon since the lock check.
    let stale = read_runtime(dir).map(|runtime| runtime.token);
    drop(lock);
    start_daemon(dir).await?;
    let runtime = wait_for_runtime(dir, stale.as_deref()).await?;
    open(runtime.port, &runtime.token, MODE_ATTACH).await
}

/// Why a daemon from another build cannot be retired without asking, or `None` if nothing would be
/// lost. A daemon that does not answer counts as busy.
async fn busy_reason(runtime: &DaemonRuntime) -> Option<&'static str> {
    let activity = tokio::time::timeout(STATUS_WAIT, query_activity(runtime))
        .await
        .ok()
        .and_then(Result::ok);
    match activity {
        None => Some("could not say whether it is in use"),
        Some(activity) if activity.client_attached => {
            Some("another Maestro window is connected to it")
        }
        Some(activity) if activity.turn_active => {
            Some("an agent is working in one of its sessions")
        }
        Some(_) => None,
    }
}

async fn query_activity(runtime: &DaemonRuntime) -> Result<DaemonActivity, String> {
    let stream = open(runtime.port, &runtime.token, MODE_STATUS).await?;
    let mut line = String::new();
    BufReader::new(stream)
        .read_line(&mut line)
        .await
        .map_err(|e| e.to_string())?;
    serde_json::from_str(line.trim()).map_err(|e| e.to_string())
}

/// Start a daemon that outlives us.
///
/// Deliberately not `kill_on_drop`: the whole point is a server that survives the process that
/// started it. Its standard streams go nowhere, so it holds no pipe belonging to the app. It is
/// told the directory outright, because [`claim_dir`] took it out of the environment.
async fn start_daemon(dir: &Path) -> Result<(), String> {
    use maestro_protocol::command_ext::NoConsoleWindow;
    let exe = std::env::current_exe().map_err(|e| format!("cannot locate this binary: {e}"))?;
    tokio::process::Command::new(exe)
        .arg("daemon")
        .env(DAEMON_DIR_ENV, dir)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .no_console_window()
        .spawn()
        .map(|_child| ())
        .map_err(|e| format!("cannot start maestro-server daemon: {e}"))
}

/// Wait for a runtime file other than the one left behind by a daemon that is gone.
fn fresh_runtime(dir: &Path, stale_token: Option<&str>) -> Option<DaemonRuntime> {
    read_runtime(dir).filter(|runtime| Some(runtime.token.as_str()) != stale_token)
}

async fn wait_for_runtime(dir: &Path, stale_token: Option<&str>) -> Result<DaemonRuntime, String> {
    wait_for(STARTUP_WAIT, || fresh_runtime(dir, stale_token).is_some())
        .await
        .map_err(|_| "maestro-server daemon did not start".to_string())?;
    fresh_runtime(dir, stale_token).ok_or_else(|| "maestro-server daemon did not start".to_string())
}

/// Poll `ready` every 50ms until it holds or `limit` elapses.
async fn wait_for(limit: Duration, mut ready: impl FnMut() -> bool) -> Result<(), ()> {
    let deadline = tokio::time::Instant::now() + limit;
    loop {
        if ready() {
            return Ok(());
        }
        if tokio::time::Instant::now() >= deadline {
            return Err(());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

/// Open a connection and announce the token and mode.
async fn open(port: u16, token: &str, mode: &str) -> Result<TcpStream, String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port))
        .await
        .map_err(|e| format!("cannot reach maestro-server daemon on port {port}: {e}"))?;
    stream
        .write_all(format!("{token}\n{mode}\n").as_bytes())
        .await
        .map_err(|e| format!("cannot greet maestro-server daemon: {e}"))?;
    stream
        .flush()
        .await
        .map_err(|e| format!("cannot greet maestro-server daemon: {e}"))?;
    Ok(stream)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runtime_at(dir: &Path, version: &str) {
        std::fs::create_dir_all(dir).unwrap();
        write_runtime(
            dir,
            &DaemonRuntime {
                port: 1234,
                token: "t".to_string(),
                version: version.to_string(),
                protocol_version: PROTOCOL_VERSION,
                pid: 1,
            },
        )
        .unwrap();
    }

    #[test]
    fn dir_prefers_the_environment_over_home() {
        let tmp = tempfile::tempdir().unwrap();
        std::env::set_var(DAEMON_DIR_ENV, tmp.path());
        assert_eq!(read_dir().unwrap(), tmp.path());
        // A blank value is not a path to the process working directory.
        std::env::set_var(DAEMON_DIR_ENV, "   ");
        assert!(read_dir().unwrap().ends_with(DAEMON_DIR_DEFAULT));
        // A test build is a debug build, which leaves the installed app's stores alone.
        #[cfg(debug_assertions)]
        {
            std::env::set_var(DAEMON_DIR_ENV, tmp.path().join("com.maestro.app/daemon"));
            assert!(read_dir().is_err());
        }
        std::env::remove_var(DAEMON_DIR_ENV);
    }

    #[test]
    fn a_published_runtime_file_reads_back() {
        let tmp = tempfile::tempdir().unwrap();
        runtime_at(tmp.path(), "9.9.9");
        let runtime = read_runtime(tmp.path()).unwrap();
        assert_eq!(runtime.port, 1234);
        assert_eq!(runtime.version, "9.9.9");
        // The temporary file it was written through is not left behind.
        let strays: Vec<_> = std::fs::read_dir(tmp.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .filter(|name| name != DAEMON_RUNTIME_FILE)
            .collect();
        assert!(strays.is_empty(), "left behind {strays:?}");
    }

    #[test]
    fn a_truncated_runtime_file_is_not_a_daemon() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join(DAEMON_RUNTIME_FILE), b"{\"port\":").unwrap();
        assert!(read_runtime(tmp.path()).is_none());
    }

    #[test]
    fn the_lock_and_not_the_runtime_file_says_a_daemon_is_alive() {
        let tmp = tempfile::tempdir().unwrap();
        // A runtime file left behind by a daemon that died.
        runtime_at(tmp.path(), env!("CARGO_PKG_VERSION"));
        let lock = open_lock(tmp.path()).unwrap();
        assert!(!daemon_is_running(&lock));

        // A second handle on the same file, held the way a running daemon holds it.
        let held = open_lock(tmp.path()).unwrap();
        held.try_lock_exclusive().unwrap();
        assert!(daemon_is_running(&lock));
        fs2::FileExt::unlock(&held).unwrap();
        assert!(!daemon_is_running(&lock));
    }

    #[test]
    fn a_runtime_file_left_by_a_killed_daemon_is_not_the_new_one() {
        let tmp = tempfile::tempdir().unwrap();
        // Token "t", left behind by a daemon that was killed rather than stopped.
        runtime_at(tmp.path(), env!("CARGO_PKG_VERSION"));
        let stale = read_runtime(tmp.path()).map(|runtime| runtime.token);
        assert!(fresh_runtime(tmp.path(), stale.as_deref()).is_none());

        write_runtime(
            tmp.path(),
            &DaemonRuntime {
                port: 5678,
                token: "new".to_string(),
                version: env!("CARGO_PKG_VERSION").to_string(),
                protocol_version: PROTOCOL_VERSION,
                pid: 2,
            },
        )
        .unwrap();
        let fresh = fresh_runtime(tmp.path(), stale.as_deref()).expect("the new daemon's file");
        assert_eq!(fresh.port, 5678);
        // With nothing stale to begin with, any file is the new one.
        assert!(fresh_runtime(tmp.path(), None).is_some());
    }

    #[tokio::test]
    async fn a_daemon_that_cleaned_up_stopped_on_purpose_and_one_that_did_not_crashed() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(tmp.path()).unwrap();
        assert!(stopped_on_purpose(tmp.path()).await);
        // A crash releases the lock but leaves the runtime file behind.
        runtime_at(tmp.path(), env!("CARGO_PKG_VERSION"));
        assert!(!stopped_on_purpose(tmp.path()).await);
    }

    #[tokio::test]
    async fn wait_for_gives_up() {
        assert!(wait_for(Duration::from_millis(80), || false).await.is_err());
        assert!(wait_for(Duration::from_millis(80), || true).await.is_ok());
    }

    #[tokio::test]
    async fn another_build_learns_whether_retiring_the_daemon_would_cost_anything() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let runtime = DaemonRuntime {
            port: listener.local_addr().unwrap().port(),
            token: "t".to_string(),
            version: "0.0.1".to_string(),
            protocol_version: PROTOCOL_VERSION,
            pid: 1,
        };
        let sink = crate::client_sink::ClientSink::detached();
        let (msg_tx, _msg_rx) = tokio::sync::mpsc::channel(4);
        tokio::spawn({
            let sink = sink.clone();
            async move {
                loop {
                    let (stream, _) = listener.accept().await.unwrap();
                    let (sink, msg_tx) = (sink.clone(), msg_tx.clone());
                    tokio::spawn(async move {
                        serve_client(stream, "t", &sink, &msg_tx).await;
                    });
                }
            }
        });

        assert_eq!(busy_reason(&runtime).await, None);

        // A window attaches and stays: the status is still answered, and says so.
        let mut window = open(runtime.port, &runtime.token, MODE_ATTACH)
            .await
            .unwrap();
        write_framed(
            &mut window,
            &maestro_protocol::ServerRequest::Handshake(maestro_protocol::HandshakeRequest {
                protocol_version: PROTOCOL_VERSION,
            }),
        )
        .await
        .unwrap();
        read_framed::<maestro_protocol::ServerResponse, _>(&mut window)
            .await
            .unwrap();
        assert_eq!(
            busy_reason(&runtime).await,
            Some("another Maestro window is connected to it")
        );

        // A turn in flight anywhere in the process is busy too.
        drop(window);
        wait_for(Duration::from_secs(2), || {
            sink.try_lock().is_ok_and(|s| !s.is_attached())
        })
        .await
        .unwrap();
        let turn = crate::sessions::new_turn_flag();
        turn.store(true, std::sync::atomic::Ordering::SeqCst);
        assert_eq!(
            busy_reason(&runtime).await,
            Some("an agent is working in one of its sessions")
        );
        drop(turn);
        assert_eq!(busy_reason(&runtime).await, None);
    }

    #[tokio::test]
    async fn a_daemon_that_cannot_answer_status_counts_as_busy() {
        // What a daemon from before `STATUS` existed does: read the mode, not know it, hang up.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                drop(stream);
            }
        });
        let runtime = DaemonRuntime {
            port,
            token: "t".to_string(),
            version: "0.0.1".to_string(),
            protocol_version: PROTOCOL_VERSION,
            pid: 1,
        };
        assert_eq!(
            busy_reason(&runtime).await,
            Some("could not say whether it is in use")
        );
    }
}
