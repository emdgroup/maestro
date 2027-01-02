//! The config options a session last ran on: its model, effort, mode and whatever else its agent
//! offers.
//!
//! An agent loads a conversation back on its own defaults, so what the session was set to is kept
//! here and set again on every load. A value the agent no longer offers is skipped, which leaves
//! the default in its place.

use acp::v1::schema::{
    SessionConfigId, SessionConfigOptionValue, SessionConfigValueId, SetSessionConfigOptionRequest,
};
use agent_client_protocol as acp;
use maestro_protocol::{ConfigOptionUpdatedResponse, ServerResponse};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{Map, Value};

use crate::helpers::{send_diag, send_response};
use crate::session::command_loop::serialize_config_options;
use crate::sessions::{MODEL_OPTION, MODE_OPTION};

/// `options` is a JSON object of option id to value. A table of its own rather than a column on
/// `sessions`, because a session's first settings are answered before its row is written.
pub(crate) const V18_SESSION_OPTIONS: &str = "
CREATE TABLE session_options (
    acp_session_id TEXT PRIMARY KEY,
    options        TEXT NOT NULL
);
";

fn write(conn: &Connection, acp_session_id: &str, options: &[Value]) -> Result<(), String> {
    let values: Map<String, Value> = options
        .iter()
        .filter_map(|option| {
            let id = option.get("id")?.as_str()?;
            Some((id.to_string(), option.get("currentValue")?.clone()))
        })
        .collect();
    if values.is_empty() {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO session_options (acp_session_id, options) VALUES (?1, ?2)
         ON CONFLICT(acp_session_id) DO UPDATE SET options = excluded.options",
        params![acp_session_id, Value::Object(values).to_string()],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record a session's options: {e}"))
}

/// The agent switched mode on its own, as on leaving a plan.
fn write_mode(conn: &Connection, acp_session_id: &str, mode_id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE session_options SET options = json_replace(options, '$.mode', ?2)
         WHERE acp_session_id = ?1",
        params![acp_session_id, mode_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record a session's mode: {e}"))
}

fn read(conn: &Connection, acp_session_id: &str) -> Result<Map<String, Value>, String> {
    let text: Option<String> = conn
        .query_row(
            "SELECT options FROM session_options WHERE acp_session_id = ?1",
            [acp_session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("cannot read a session's options: {e}"))?;
    text.map_or(Ok(Map::new()), |text| {
        serde_json::from_str(&text).map_err(|e| format!("cannot read a session's options: {e}"))
    })
}

/// Drop the options of conversations no row names any more. Only while nothing is live: a session
/// coming up has options before it has a row.
pub(crate) fn drop_orphans(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "DELETE FROM session_options
         WHERE acp_session_id NOT IN (SELECT acp_session_id FROM sessions)",
        [],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot drop old session options: {e}"))
}

/// Keep what the session is set to now.
pub(crate) async fn note(acp_session_id: &str, options: &[Value]) {
    if let Some(store) = crate::project_store::SHARED.get() {
        crate::project_store::report(write(&*store.lock().await, acp_session_id, options));
    }
}

/// Follow the changes the agent makes itself.
pub(crate) async fn note_update(acp_session_id: &str, payload: &Value) {
    match payload.get("sessionUpdate").and_then(Value::as_str) {
        Some("config_option_update") => {
            if let Some(options) = payload.get("configOptions").and_then(Value::as_array) {
                note(acp_session_id, options).await;
            }
        }
        Some("current_mode_update") => {
            if let (Some(mode_id), Some(store)) = (
                payload.get("currentModeId").and_then(Value::as_str),
                crate::project_store::SHARED.get(),
            ) {
                crate::project_store::report(write_mode(
                    &*store.lock().await,
                    acp_session_id,
                    mode_id,
                ));
            }
        }
        _ => {}
    }
}

/// What the session was last set to, in the order to set it again: the model first, since the
/// other options depend on it, and the mode last, as [`crate::sessions::settings_commands`] does.
/// Read before the load, whose own updates overwrite it with the defaults.
pub(crate) async fn saved(acp_session_id: &str) -> Vec<(String, Value)> {
    let Some(store) = crate::project_store::SHARED.get() else {
        return Vec::new();
    };
    match read(&*store.lock().await, acp_session_id) {
        Ok(options) => in_order(options),
        Err(e) => {
            send_diag("warn", format!("[project-store] {e}"));
            Vec::new()
        }
    }
}

fn in_order(options: Map<String, Value>) -> Vec<(String, Value)> {
    let mut options: Vec<_> = options.into_iter().collect();
    options.sort_by_key(|(id, _)| match id.as_str() {
        MODEL_OPTION => 0,
        MODE_OPTION => 2,
        _ => 1,
    });
    options
}

#[derive(Debug, PartialEq)]
enum Step {
    /// The session already has it.
    Holds,
    Set,
    /// The agent has no such option, or no such value for it.
    Gone,
}

fn step(options: &[Value], id: &str, value: &Value) -> Step {
    let Some(option) = options.iter().find(|option| option["id"] == id) else {
        return Step::Gone;
    };
    if option["currentValue"] == *value {
        return Step::Holds;
    }
    let offered = if option["type"] == "boolean" {
        value.is_boolean()
    } else {
        // Flat, or in groups that each hold a list of their own.
        option["options"].as_array().is_some_and(|choices| {
            choices.iter().any(|choice| {
                choice["value"] == *value
                    || choice["options"]
                        .as_array()
                        .is_some_and(|group| group.iter().any(|c| c["value"] == *value))
            })
        })
    };
    if offered {
        Step::Set
    } else {
        Step::Gone
    }
}

/// Put a just-loaded session back on `saved`, leaving `options` as the agent last reported them.
/// Returns the ids of the options that took, each announced to the window.
pub(crate) async fn restore(
    cx: &acp::v1::ConnectionTo<acp::Agent>,
    acp_session_id: &str,
    maestro_session_id: &str,
    saved: Vec<(String, Value)>,
    options: &mut Vec<acp::v1::schema::SessionConfigOption>,
    stdout: &crate::ClientOut,
) -> Vec<String> {
    let mut restored = Vec::new();
    for (id, value) in saved {
        match step(&serialize_config_options(options), &id, &value) {
            Step::Holds => {}
            Step::Gone => {
                send_diag(
                    "info",
                    format!("[session] {id}={value} is no longer offered, keeping the default"),
                );
                continue;
            }
            Step::Set => {
                let typed: SessionConfigOptionValue = match &value {
                    Value::Bool(on) => SessionConfigOptionValue::boolean(*on),
                    value => {
                        SessionConfigValueId::new(value.as_str().unwrap_or_default().to_string())
                            .into()
                    }
                };
                let answer = cx
                    .send_request(SetSessionConfigOptionRequest::new(
                        acp_session_id.to_string(),
                        SessionConfigId::new(id.clone()),
                        typed,
                    ))
                    .block_task()
                    .await;
                match answer {
                    Ok(answer) => *options = answer.config_options,
                    Err(e) => {
                        send_diag("warn", format!("[session] cannot restore {id}: {e}"));
                        continue;
                    }
                }
            }
        }
        let updated = ServerResponse::ConfigOptionUpdated(ConfigOptionUpdatedResponse {
            session_id: maestro_session_id.to_string(),
            config_id: id.clone(),
            value: value
                .as_str()
                .map_or_else(|| value.to_string(), str::to_string),
            config_options: serialize_config_options(options),
        });
        let _ = send_response(stdout, &updated).await;
        restored.push(id);
    }
    restored
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn options() -> Vec<Value> {
        vec![
            json!({ "id": "mode", "type": "select", "currentValue": "default",
                    "options": [{ "value": "default" }, { "value": "plan" }] }),
            json!({ "id": "model", "type": "select", "currentValue": "sonnet",
                    "options": [{ "group": "g", "options": [
                        { "value": "sonnet" }, { "value": "opus" }] }] }),
            json!({ "id": "effort", "type": "select", "currentValue": "high",
                    "options": [{ "value": "low" }, { "value": "high" }] }),
            json!({ "id": "fast", "type": "boolean", "currentValue": true }),
        ]
    }

    #[test]
    fn options_come_back_model_first_and_follow_the_agent_s_mode() {
        let conn = crate::project_store::open_in_memory();
        write(&conn, "a", &options()).expect("write");
        // A report with no options in it is not one that clears them.
        write(&conn, "a", &[]).expect("write nothing");
        write_mode(&conn, "a", "plan").expect("mode");

        let saved = in_order(read(&conn, "a").expect("read"));
        assert_eq!(saved[0], ("model".to_string(), json!("sonnet")));
        assert_eq!(saved[3], ("mode".to_string(), json!("plan")));
        assert!(saved.contains(&("fast".to_string(), json!(true))));

        assert!(read(&conn, "unknown").expect("read").is_empty());
        drop_orphans(&conn).expect("drop");
        assert!(read(&conn, "a").expect("read").is_empty());
    }

    #[test]
    fn only_a_value_the_agent_still_offers_is_set() {
        let options = options();
        assert_eq!(step(&options, "model", &json!("sonnet")), Step::Holds);
        assert_eq!(step(&options, "model", &json!("opus")), Step::Set);
        assert_eq!(step(&options, "model", &json!("retired")), Step::Gone);
        assert_eq!(step(&options, "effort", &json!("low")), Step::Set);
        assert_eq!(step(&options, "fast", &json!(false)), Step::Set);
        assert_eq!(step(&options, "fast", &json!("false")), Step::Gone);
        assert_eq!(step(&options, "removed", &json!("x")), Step::Gone);
    }
}
