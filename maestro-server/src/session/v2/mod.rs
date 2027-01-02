//! Sessions with an agent that speaks ACP v2.
//!
//! Everything that differs from v1 on the wire is in here, next to the v1 flow rather than inside
//! it, so either can change or go without the other. What both versions share, the router, the
//! permission rules, usage, titles and the task pipeline, is called from here and lives outside.
//!
//! Payloads reach the windows as the agent sent them, marked with `protocolVersion: 2`, except for
//! config options, which are given v1's field names since the composer, usage and automations all
//! read those (see [`convert`]).

mod calls;
mod commands;
mod connection;
mod convert;
mod handlers;
#[cfg(test)]
mod tests;
mod turns;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use agent_client_protocol as acp;

pub(super) use connection::{agent_options, create_session, load_session, start, Opening, Start};
use turns::{Turn, Turns};

/// A v2 connection and the sessions open on it.
#[derive(Clone)]
pub struct Link {
    pub(crate) cx: acp::v2::ConnectionTo<acp::Agent>,
    sessions: Sessions,
    /// Whether the agent takes stdio MCP servers, which v2 no longer requires of it.
    mcp_stdio: bool,
}

/// Maestro session id to what this flow follows about it.
type Sessions = Arc<Mutex<HashMap<String, Arc<Session>>>>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) struct Session {
    maestro_sid: String,
    /// The flag `ActiveSession` holds the other end of: whether a turn is open.
    turn_active: Arc<AtomicBool>,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    turns: Turns,
    calls: calls::ToolCalls,
    /// The prompts sent while the agent worked that it has not taken in, by their `waitingId`.
    waiting: HashMap<String, acp::v2::schema::RequestId>,
    /// `session/resume` is sending the history, so user messages are news to the window.
    replaying: bool,
}

impl Session {
    fn new(maestro_sid: String, replaying: bool) -> Arc<Self> {
        Arc::new(Self {
            maestro_sid,
            turn_active: crate::sessions::new_turn_flag(),
            state: Mutex::new(State {
                replaying,
                ..Default::default()
            }),
        })
    }

    /// Applies `step` to the turns and brings the shared flag in line with the result.
    fn turns<T>(&self, step: impl FnOnce(&mut Turns) -> T) -> T {
        let mut state = lock(&self.state);
        let result = step(&mut state.turns);
        self.turn_active
            .store(state.turns.is_open(), Ordering::SeqCst);
        result
    }
}
