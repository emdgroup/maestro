//! Which ACP version an agent speaks, asked of a process of its own.
//!
//! An agent answers `initialize` with the highest version it supports up to the one it is asked for,
//! and needs no account or session to do it. Starting an agent for its sessions
//! (`session::pre_initialize_agent`) finds the same thing out, so the two share what they learn.

use std::collections::{BTreeMap, HashMap};
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWriteExt, BufReader};

/// Room for `npx` to download a package that changed version since it was last run.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(45);
/// How long an agent gets to leave by itself once its input closes, before it is killed. Killing
/// reaches the direct child only, which for `npx` is not the agent.
const EXIT_TIMEOUT: Duration = Duration::from_secs(10);

/// The command, arguments and environment an agent starts with. An `npx` package carries its version
/// in the arguments, so an updated agent is asked again.
pub(crate) type Launch = (String, Vec<String>, BTreeMap<String, String>);

pub(crate) fn launch(cmd: &str, args: &[String], env: &HashMap<String, String>) -> Launch {
    let env = env.clone().into_iter().collect();
    (cmd.to_string(), args.to_vec(), env)
}

// ponytail: an agent run from a plain binary and replaced in place keeps its old answer until this
// server restarts. Add the file's modification time to the key if that bites.
static ANSWERS: LazyLock<Mutex<HashMap<Launch, u16>>> = LazyLock::new(Default::default);
/// Held while asking.
static ASKING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn answers() -> MutexGuard<'static, HashMap<Launch, u16>> {
    ANSWERS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The version an agent was found to speak since this server started.
pub(crate) fn known(launch: &Launch) -> Option<u16> {
    answers().get(launch).copied()
}

pub(crate) fn remember(launch: Launch, version: u16) {
    answers().insert(launch, version);
}

/// The ACP version the agent answers when asked for 2.
///
/// Agents are asked one at a time, and two callers asking about the same agent start it once. An
/// agent that fails to answer is not remembered.
pub(crate) async fn acp_version(
    cmd: &str,
    args: &[String],
    env: &HashMap<String, String>,
) -> Result<u16, String> {
    let launch = launch(cmd, args, env);
    if let Some(version) = known(&launch) {
        return Ok(version);
    }
    let _asking = ASKING.lock().await;
    if let Some(version) = known(&launch) {
        return Ok(version);
    }
    let version = ask(cmd, args, env).await?;
    remember(launch, version);
    Ok(version)
}

async fn ask(cmd: &str, args: &[String], env: &HashMap<String, String>) -> Result<u16, String> {
    let home = maestro_protocol::paths::home_dir()?;
    let mut child = super::spawn_agent_subprocess(cmd, args, &home.to_string_lossy(), env).await?;
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    let mut stdout = BufReader::new(child.stdout.take().ok_or("no stdout")?);
    let mut stderr = child.stderr.take().ok_or("no stderr")?;
    // Read so that a chatty agent does not block on a full pipe.
    tokio::spawn(async move { tokio::io::copy(&mut stderr, &mut tokio::io::sink()).await });

    let request = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": 2,
            "info": { "name": "maestro-server", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": {},
        },
    });
    // A failed write means the agent is gone, which reading its answer reports.
    let _ = stdin.write_all(format!("{request}\n").as_bytes()).await;
    let answer = answer_within(ANSWER_TIMEOUT, &mut stdout).await;

    drop(stdin);
    tokio::spawn(async move {
        let _ = tokio::time::timeout(EXIT_TIMEOUT, async {
            let _ = tokio::io::copy(&mut stdout, &mut tokio::io::sink()).await;
            child.wait().await
        })
        .await;
    });
    answer
}

async fn answer_within(
    limit: Duration,
    stdout: &mut (impl AsyncBufRead + Unpin),
) -> Result<u16, String> {
    tokio::time::timeout(limit, read_answer(stdout))
        .await
        .map_err(|_| "The agent did not answer in time".to_string())?
}

/// Read until the answer to `initialize`, skipping whatever else the agent prints first.
async fn read_answer(stdout: &mut (impl AsyncBufRead + Unpin)) -> Result<u16, String> {
    let mut lines = stdout.lines();
    loop {
        let line = lines
            .next_line()
            .await
            .map_err(|e| format!("Reading the agent failed: {e}"))?
            .ok_or("The agent exited before answering")?;
        let Ok(message) = serde_json::from_str::<serde_json::Value>(&line) else {
            continue;
        };
        if message["id"] != 1 {
            continue;
        }
        // Refusing the request altogether is how an agent that knows only v1 may answer it.
        if message.get("error").is_some() {
            return Ok(1);
        }
        return message["result"]["protocolVersion"]
            .as_u64()
            .and_then(|version| u16::try_from(version).ok())
            .ok_or_else(|| "The agent answered without a protocol version".to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn read(printed: &str) -> Result<u16, String> {
        read_answer(&mut printed.as_bytes()).await
    }

    #[tokio::test]
    async fn the_answer_is_the_version_the_agent_picks() {
        for version in [1, 2] {
            let line = format!(r#"{{"id":1,"result":{{"protocolVersion":{version}}}}}"#);
            assert_eq!(read(&line).await, Ok(version));
        }
    }

    #[tokio::test]
    async fn an_agent_that_refuses_v2_speaks_v1() {
        let refused = r#"{"id":1,"error":{"code":-32602,"message":"Invalid params"}}"#;
        assert_eq!(read(refused).await, Ok(1));
    }

    #[tokio::test]
    async fn logs_and_notifications_before_the_answer_are_skipped() {
        let printed =
            "Loading...\n{\"method\":\"log\"}\n{\"id\":1,\"result\":{\"protocolVersion\":2}}\n";
        assert_eq!(read(printed).await, Ok(2));
    }

    #[tokio::test]
    async fn no_usable_answer_is_an_error_and_not_v1() {
        assert!(read("").await.is_err());
        assert!(read("npm error 404\n").await.is_err());
        assert!(read(r#"{"id":1,"result":{}}"#).await.is_err());
        let (_open, silent) = tokio::io::duplex(64);
        let limit = Duration::from_millis(50);
        assert!(answer_within(limit, &mut BufReader::new(silent))
            .await
            .is_err());
    }

    /// A fake agent that notes each start in `starts` beside it.
    fn agent(dir: &std::path::Path, prints: &str) -> (String, Vec<String>) {
        if cfg!(windows) {
            let script = dir.join("agent.cmd");
            let body = format!("@echo off\r\necho x>>\"%~dp0starts\"\r\n{prints}\r\n");
            std::fs::write(&script, body).unwrap();
            (script.to_string_lossy().into_owned(), vec![])
        } else {
            let script = dir.join("agent.sh");
            let body = format!("echo x >> \"$(dirname \"$0\")/starts\"\n{prints}\n");
            std::fs::write(&script, body).unwrap();
            let script = script.to_string_lossy().into_owned();
            ("sh".to_string(), vec![script])
        }
    }

    fn starts(dir: &std::path::Path) -> usize {
        std::fs::read_to_string(dir.join("starts"))
            .unwrap()
            .lines()
            .count()
    }

    #[tokio::test]
    async fn an_answer_is_remembered_and_a_failure_is_not() {
        let env = HashMap::new();
        let answers = tempfile::tempdir().unwrap();
        let json = r#"{"id":1,"result":{"protocolVersion":2}}"#;
        let quoted = if cfg!(windows) {
            format!("echo {json}")
        } else {
            format!("echo '{json}'")
        };
        let (cmd, args) = agent(answers.path(), &quoted);
        let (one, two) = tokio::join!(
            acp_version(&cmd, &args, &env),
            acp_version(&cmd, &args, &env)
        );
        assert_eq!((one, two), (Ok(2), Ok(2)));
        assert_eq!(starts(answers.path()), 1);

        let fails = tempfile::tempdir().unwrap();
        let (cmd, args) = agent(fails.path(), "exit 1");
        assert!(acp_version(&cmd, &args, &env).await.is_err());
        assert!(acp_version(&cmd, &args, &env).await.is_err());
        assert_eq!(starts(fails.path()), 2);
    }

    /// Starts the real adapters, downloading them if needed, so it only runs when asked for.
    #[tokio::test]
    #[ignore]
    async fn real_agents_answer() {
        for (package, flag, expected) in [
            ("@agentclientprotocol/claude-agent-acp@0.120.1", None, 2),
            ("@agentclientprotocol/codex-acp@2.18.0", None, 2),
            ("@google/gemini-cli@0.74.1", Some("--acp"), 1),
            ("@github/copilot@1.0.129", Some("--acp"), 1),
        ] {
            let mut args = vec!["-y".to_string(), "--".to_string(), package.to_string()];
            args.extend(flag.map(str::to_string));
            let version = acp_version("npx", &args, &HashMap::new()).await;
            assert_eq!(version, Ok(expected), "{package}");
        }
    }
}
