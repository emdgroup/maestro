//! Names and titles: Maestro's name for a session, and the title its agent has for it.
//!
//! A name the user, a task or an automation chose is sent to the agent, which then stops titling
//! the session itself. A generated placeholder is not. A title the agent comes up with replaces
//! nothing on its own: it is offered to the user, once, and a rename is what accepts it.
//!
//! All of it is on the session's row, so an offer or a refusal outlives the window and the daemon.

use agent_client_protocol as acp;
use maestro_protocol::{
    NameOrigin, RejectSessionTitleRequest, ServerResponse, SessionTitleSuggested,
};
use rusqlite::{params, Connection, OptionalExtension};
use std::sync::atomic::Ordering;

use crate::project_store::Store;
use crate::send_diag;
use crate::sessions::{ActiveSession, SessionCommand, SessionRouter};

/// `name_origin` is NULL for a placeholder and for every name from before this step. `sent_name`
/// is the last name the agent took, or refused for good.
pub(crate) const V16_SESSION_TITLES: &str = "
ALTER TABLE sessions ADD COLUMN name_origin TEXT;
ALTER TABLE sessions ADD COLUMN suggested_title TEXT;
ALTER TABLE sessions ADD COLUMN rejected_title TEXT;
ALTER TABLE sessions ADD COLUMN sent_name TEXT;
";

/// What Claude and Codex cut a title to, in UTF-16 units. Cut here as well, so the title they
/// report back is the one that was sent and is not taken for a new one.
const MAX_TITLE_UNITS: usize = 256;

pub(crate) fn origin_text(origin: NameOrigin) -> &'static str {
    match origin {
        NameOrigin::User => "user",
        NameOrigin::Maestro => "maestro",
    }
}

pub(crate) fn parse_origin(text: &str) -> Option<NameOrigin> {
    match text {
        "user" => Some(NameOrigin::User),
        "maestro" => Some(NameOrigin::Maestro),
        _ => None,
    }
}

/// One line, single spaces, no longer than an agent keeps.
fn tidy(title: &str) -> String {
    let line = title.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut units = 0;
    let kept: String = line
        .chars()
        .take_while(|c| {
            units += c.len_utf16();
            units <= MAX_TITLE_UNITS
        })
        .collect();
    kept.trim_end().to_string()
}

pub(crate) fn suggested(acp_session_id: String, title: Option<String>) -> ServerResponse {
    ServerResponse::SessionTitleSuggested(SessionTitleSuggested {
        acp_session_id,
        title,
    })
}

struct Row {
    name: Option<String>,
    origin: Option<NameOrigin>,
    suggested: Option<String>,
    rejected: Option<String>,
    sent: Option<String>,
}

/// The row where `column` is `value`. By the conversation's id while it loads, when its row holds
/// no routing id yet, and by the routing id otherwise.
fn row(conn: &Connection, column: &str, value: &str) -> Result<Option<Row>, String> {
    conn.query_row(
        &format!(
            "SELECT session_name, name_origin, task_id IS NOT NULL, suggested_title,
                    rejected_title, sent_name
             FROM sessions WHERE {column} = ?1"
        ),
        [value],
        |row| {
            let origin: Option<String> = row.get(1)?;
            let of_task: bool = row.get(2)?;
            Ok(Row {
                name: row.get(0)?,
                // A task's session from before origins were recorded is still the task's.
                origin: origin
                    .as_deref()
                    .and_then(parse_origin)
                    .or(of_task.then_some(NameOrigin::Maestro)),
                suggested: row.get(3)?,
                rejected: row.get(4)?,
                sent: row.get(5)?,
            })
        },
    )
    .optional()
    .map_err(|e| format!("cannot read a session's name: {e}"))
}

pub(crate) fn has_offer(conn: &Connection, acp_session_id: &str) -> Result<bool, String> {
    Ok(row(conn, "acp_session_id", acp_session_id)?.is_some_and(|row| row.suggested.is_some()))
}

impl Row {
    /// What to offer now that the agent calls the session `title`.
    fn offer(&self, title: Option<&str>, takes_titles: bool) -> Option<String> {
        let title = title.map(tidy).filter(|title| !title.is_empty())?;
        let is = |other: &Option<String>| other.as_deref().is_some_and(|o| tidy(o) == title);
        let refused = self.origin == Some(NameOrigin::Maestro)
            || is(&self.name)
            || is(&self.rejected)
            // An agent that cannot be told the name would go on offering its own.
            || (self.rejected.is_some() && !takes_titles);
        (!refused).then_some(title)
    }

    /// The name the agent has yet to be told.
    fn unsent(&self) -> Option<String> {
        self.origin?;
        self.name
            .as_deref()
            .map(tidy)
            .filter(|name| !name.is_empty() && self.sent.as_deref() != Some(name))
    }
}

/// The agent calls the conversation `title`. Returns the offer when that changes it, `None` inside
/// for one withdrawn.
fn note_title(
    conn: &Connection,
    acp_session_id: &str,
    title: Option<&str>,
    takes_titles: bool,
) -> Result<Option<Option<String>>, String> {
    let Some(row) = row(conn, "acp_session_id", acp_session_id)? else {
        return Ok(None);
    };
    let offer = row.offer(title, takes_titles);
    if offer == row.suggested {
        return Ok(None);
    }
    conn.execute(
        "UPDATE sessions SET suggested_title = ?2 WHERE acp_session_id = ?1",
        params![acp_session_id, offer],
    )
    .map_err(|e| format!("cannot record a title: {e}"))?;
    Ok(Some(offer))
}

/// The user keeps the name over `title`. A name of theirs is then due at the agent again, whose
/// own title has replaced it there.
pub(crate) fn reject(conn: &Connection, request: &RejectSessionTitleRequest) -> Result<(), String> {
    conn.execute(
        "UPDATE sessions SET rejected_title = ?3, suggested_title = NULL, sent_name = NULL
         WHERE agent_id = ?1 AND acp_session_id = ?2",
        params![request.agent_id, request.acp_session_id, request.title],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot turn down a title: {e}"))
}

/// The title of a `session_info_update`: `None` when the update says nothing about it, `None`
/// inside when it clears it.
fn title_in(payload: &serde_json::Value) -> Option<Option<&str>> {
    (payload.get("sessionUpdate")?.as_str()? == "session_info_update")
        .then(|| payload.get("title"))?
        .map(|title| title.as_str())
}

/// Offer the title an update carries, if it carries one worth offering.
pub(crate) async fn note_update(
    acp_session_id: &str,
    payload: &serde_json::Value,
    router: &SessionRouter,
    stdout: &crate::ClientOut,
) {
    let (Some(title), Some(store)) = (title_in(payload), crate::project_store::SHARED.get()) else {
        return;
    };
    let changed = note_title(
        &*store.lock().await,
        acp_session_id,
        title,
        router.takes_titles.load(Ordering::Relaxed),
    );
    match changed {
        Ok(Some(offer)) => {
            crate::helpers::broadcast(stdout, suggested(acp_session_id.to_string(), offer)).await;
        }
        Ok(None) => {}
        Err(e) => send_diag("warn", format!("[title] {e}")),
    }
}

/// Tell the agent the session's name, when it is one to tell and the agent has not been told.
/// Also run at every turn end, since Codex may refuse a session it has not saved yet.
pub(crate) async fn send_name(store: &Store, session_id: &str, session: &ActiveSession) {
    let takes_titles = session
        .cleanup
        .as_ref()
        .is_some_and(|cleanup| cleanup.router.takes_titles.load(Ordering::Relaxed));
    if !takes_titles {
        return;
    }
    let read = row(&*store.lock().await, "session_id", session_id);
    match read {
        Ok(row) => {
            if let Some(name) = row.as_ref().and_then(Row::unsent) {
                // Never waited on, this runs on the main loop. A full channel is a busy session,
                // and its next turn end tries again.
                let _ = session.cmd_tx.try_send(SessionCommand::SetTitle(name));
            }
        }
        Err(e) => send_diag("warn", format!("[title] {e}")),
    }
}

/// A session has its row: send its name, and show the offer it may hold from before.
pub(crate) async fn came_up(
    store: &Store,
    session_id: &str,
    session: &ActiveSession,
    stdout: &crate::ClientOut,
) {
    send_name(store, session_id, session).await;
    let read = row(&*store.lock().await, "session_id", session_id);
    let offer = read.ok().flatten().and_then(|row| {
        let title = row.suggested?;
        (row.name.as_ref() != Some(&title)).then_some(title)
    });
    if let (Some(title), Some(cleanup)) = (offer, session.cleanup.as_ref()) {
        let push = suggested(cleanup.acp_session_id.clone(), Some(title));
        crate::helpers::broadcast(stdout, push).await;
    }
}

/// The agent answered `session/set_title`.
pub(crate) async fn answered(
    session_id: &str,
    name: &str,
    result: Result<acp::v1::schema::SetSessionTitleResponse, acp::Error>,
    stdout: &crate::ClientOut,
) {
    let stored = match result {
        Ok(response) => response.title,
        // A name it will not have is not worth sending again.
        Err(e) if e.code == acp::ErrorCode::INVALID_PARAMS => {
            send_diag("warn", format!("[title] the agent refused a name: {e}"));
            name.to_string()
        }
        Err(e) => {
            send_diag(
                "info",
                format!("[title] could not name the session yet: {e}"),
            );
            return;
        }
    };
    let Some(store) = crate::project_store::SHARED.get() else {
        return;
    };
    let withdrawn = note_sent(&*store.lock().await, session_id, name, &stored);
    match withdrawn {
        Ok(Some(acp_session_id)) => {
            crate::helpers::broadcast(stdout, suggested(acp_session_id, None)).await;
        }
        Ok(None) => {}
        Err(e) => send_diag("warn", format!("[title] {e}")),
    }
}

/// The agent took `name` and keeps it as `stored`. Its own spelling of the name is no title to
/// offer: returns the conversation whose offer that withdraws.
fn note_sent(
    conn: &Connection,
    session_id: &str,
    name: &str,
    stored: &str,
) -> Result<Option<String>, String> {
    let fail = |e| format!("cannot record a sent name: {e}");
    conn.execute(
        "UPDATE sessions SET sent_name = ?2 WHERE session_id = ?1",
        params![session_id, name],
    )
    .map_err(fail)?;
    let stored = tidy(stored);
    if stored == name {
        return Ok(None);
    }
    conn.execute(
        "UPDATE sessions SET rejected_title = ?2 WHERE session_id = ?1",
        params![session_id, stored],
    )
    .map_err(fail)?;
    conn.query_row(
        "UPDATE sessions SET suggested_title = NULL
         WHERE session_id = ?1 AND suggested_title = ?2
         RETURNING acp_session_id",
        params![session_id, stored],
        |row| row.get(0),
    )
    .optional()
    .map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_store::{list, open_in_memory, rename, upsert, Started};
    use chrono::Utc;
    use maestro_protocol::{RenameSessionRequest, SessionMeta};

    fn start(conn: &Connection, name: &str, origin: Option<NameOrigin>) {
        let meta = SessionMeta {
            session_name: Some(name.to_string()),
            name_origin: origin,
            ..Default::default()
        };
        let started = Started {
            agent_id: "claude",
            acp_session_id: "a",
            project_path: "/p",
            cwd: "/p",
            meta: &meta,
            can_reload: true,
            session_id: "live",
            requested_at: Utc::now(),
        };
        assert!(upsert(conn, &started, Utc::now()).unwrap());
    }

    fn offered(conn: &Connection, title: &str) -> Option<Option<String>> {
        note_title(conn, "a", Some(title), true).unwrap()
    }

    fn turn_down(conn: &Connection, title: &str) {
        let request = RejectSessionTitleRequest {
            agent_id: "claude".to_string(),
            acp_session_id: "a".to_string(),
            title: title.to_string(),
        };
        reject(conn, &request).unwrap();
    }

    fn name(conn: &Connection, name: &str) {
        let request = RenameSessionRequest {
            project_path: "/p".to_string(),
            agent_id: "claude".to_string(),
            acp_session_id: "a".to_string(),
            cwd: "/p".to_string(),
            name: name.to_string(),
        };
        rename(conn, &request, "/p", Utc::now()).unwrap();
    }

    fn unsent(conn: &Connection) -> Option<String> {
        row(conn, "session_id", "live").unwrap().unwrap().unsent()
    }

    fn meta(conn: &Connection) -> SessionMeta {
        list(conn, "/p", true).unwrap().remove(0).0.meta
    }

    #[test]
    fn a_title_is_offered_once_and_not_again_after_a_refusal() {
        let conn = open_in_memory();
        start(&conn, "lucid-beam", None);
        assert_eq!(
            offered(&conn, "Fix\n login"),
            Some(Some("Fix login".into()))
        );
        assert_eq!(offered(&conn, "Fix login"), None, "already on offer");
        assert_eq!(meta(&conn).suggested_title.as_deref(), Some("Fix login"));

        turn_down(&conn, "Fix login");
        assert_eq!(meta(&conn).suggested_title, None);
        assert_eq!(offered(&conn, "Fix login"), None);
        assert_eq!(unsent(&conn), None, "a placeholder is not sent");
        assert_eq!(
            offered(&conn, "Fix logout"),
            Some(Some("Fix logout".into()))
        );
        assert_eq!(offered(&conn, "lucid-beam"), Some(None), "withdrawn");
    }

    #[test]
    fn a_refusal_is_final_for_an_agent_that_cannot_be_told_the_name() {
        let conn = open_in_memory();
        start(&conn, "lucid-beam", None);
        assert!(note_title(&conn, "a", Some("One"), false)
            .unwrap()
            .is_some());
        turn_down(&conn, "One");
        assert_eq!(note_title(&conn, "a", Some("Two"), false).unwrap(), None);
    }

    #[test]
    fn a_chosen_name_is_sent_once_and_again_after_a_refused_title() {
        let conn = open_in_memory();
        start(&conn, "Login  bug", Some(NameOrigin::User));
        assert_eq!(unsent(&conn).as_deref(), Some("Login bug"));
        assert_eq!(
            note_sent(&conn, "live", "Login bug", "Login bug").unwrap(),
            None
        );
        assert_eq!(unsent(&conn), None);
        assert_eq!(offered(&conn, "Login bug"), None, "the echo of the name");

        assert!(offered(&conn, "Renamed in the agent").is_some());
        turn_down(&conn, "Renamed in the agent");
        assert_eq!(unsent(&conn).as_deref(), Some("Login bug"));
    }

    #[test]
    fn accepting_a_title_or_renaming_makes_the_name_the_users() {
        let conn = open_in_memory();
        start(&conn, "lucid-beam", None);
        offered(&conn, "Fix login");
        name(&conn, "Fix login");
        let named = meta(&conn);
        assert_eq!(named.session_name.as_deref(), Some("Fix login"));
        assert_eq!(named.name_origin, Some(NameOrigin::User));
        assert_eq!(named.suggested_title, None);
        assert_eq!(unsent(&conn).as_deref(), Some("Fix login"));
    }

    #[test]
    fn a_tasks_or_automations_name_is_sent_and_never_offered_over() {
        let conn = open_in_memory();
        start(&conn, "Nightly audit", Some(NameOrigin::Maestro));
        assert_eq!(unsent(&conn).as_deref(), Some("Nightly audit"));
        assert_eq!(offered(&conn, "Audit the code"), None);
        name(&conn, "Audit");
        assert_eq!(meta(&conn).name_origin, Some(NameOrigin::Maestro));
    }

    #[test]
    fn an_agents_own_spelling_of_the_name_is_not_offered() {
        let conn = open_in_memory();
        start(&conn, "Login bug!", Some(NameOrigin::User));
        assert!(offered(&conn, "Login bug").is_some());
        let withdrawn = note_sent(&conn, "live", "Login bug!", "Login bug").unwrap();
        assert_eq!(withdrawn.as_deref(), Some("a"));
        assert_eq!(offered(&conn, "Login bug"), None);
    }

    #[test]
    fn reopening_under_the_same_name_keeps_who_chose_it() {
        let conn = open_in_memory();
        start(&conn, "Login bug", Some(NameOrigin::User));
        crate::project_store::close(&conn, "live", None, Utc::now()).unwrap();
        start(&conn, "Login bug", None);
        assert_eq!(meta(&conn).name_origin, Some(NameOrigin::User));
        crate::project_store::close(&conn, "live", None, Utc::now()).unwrap();
        start(&conn, "wise-moon", None);
        assert_eq!(meta(&conn).name_origin, None);
    }

    #[test]
    fn only_an_update_that_names_a_title_changes_it() {
        let update = |title: serde_json::Value| {
            let mut update = serde_json::json!({ "sessionUpdate": "session_info_update" });
            if title != serde_json::json!(0) {
                update["title"] = title;
            }
            title_in(&update).map(|t| t.map(str::to_string))
        };
        assert_eq!(update(serde_json::json!("T")), Some(Some("T".to_string())));
        assert_eq!(update(serde_json::Value::Null), Some(None));
        assert_eq!(update(serde_json::json!(0)), None);
        assert_eq!(
            title_in(&serde_json::json!({ "sessionUpdate": "plan" })),
            None
        );
    }

    #[test]
    fn a_long_name_is_cut_to_what_agents_keep() {
        assert_eq!(tidy(&"é".repeat(300)).chars().count(), 256);
        assert_eq!(tidy(&"😀".repeat(300)).chars().count(), 128);
    }
}
