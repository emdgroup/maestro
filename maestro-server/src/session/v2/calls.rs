//! What the agent has said about its tool calls.
//!
//! A v2 permission request names the tool call it is about and only what it changes, so the kind of
//! the call, which the rules for unattended sessions go by, is in an earlier update. Those are
//! followed here and put back together when a request comes.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};

#[derive(Default)]
pub(super) struct ToolCalls {
    /// Every call seen, since one that is over can still get an update.
    seen: HashSet<String>,
    /// The calls that are not over, as the updates so far leave them.
    open: HashMap<String, Map<String, Value>>,
}

/// A tool call's id is unique within its ACP session only, and subagents have sessions of their own.
fn key(acp_sid: &str, id: &str) -> String {
    format!("{acp_sid}/{id}")
}

/// An omitted field stays, `null` clears, a value replaces, and `_meta` does so key by key.
fn patch(call: &mut Map<String, Value>, update: &Map<String, Value>) {
    for (field, value) in update {
        match (field.as_str(), value) {
            ("sessionUpdate", _) => {}
            (_, Value::Null) => {
                call.remove(field);
            }
            ("_meta", Value::Object(meta)) => {
                let stored = call.entry("_meta").or_insert_with(|| json!({}));
                if let Some(stored) = stored.as_object_mut() {
                    patch(stored, meta);
                }
            }
            _ => {
                call.insert(field.clone(), value.clone());
            }
        }
    }
}

impl ToolCalls {
    /// Follow one update of the session `acp_sid`. Whether it is the first about its tool call.
    pub fn note(&mut self, acp_sid: &str, payload: &Value) -> bool {
        let (Some(update), Some(id)) = (payload.as_object(), payload["toolCallId"].as_str()) else {
            return false;
        };
        let key = key(acp_sid, id);
        match payload["sessionUpdate"].as_str() {
            Some("tool_call_update") => {
                let first = self.seen.insert(key.clone());
                let call = self.open.entry(key.clone()).or_default();
                patch(call, update);
                let over = matches!(
                    call.get("status").and_then(Value::as_str),
                    Some("completed" | "failed" | "cancelled")
                );
                if over {
                    self.open.remove(&key);
                }
                first
            }
            Some("tool_call_content_chunk") => {
                if let Some(call) = self.open.get_mut(&key) {
                    let content = call.entry("content").or_insert_with(|| json!([]));
                    if let Some(content) = content.as_array_mut() {
                        content.push(payload["content"].clone());
                    }
                }
                false
            }
            _ => false,
        }
    }

    /// Gives a permission request the `toolCall` a v1 one has: the whole call it is about. A
    /// command is described as the call that runs it. A request about anything else, or about
    /// nothing in particular, gets none, and the rules for unattended sessions never approve those.
    pub fn describe(&self, acp_sid: &str, request: &mut Value) {
        let subject = &request["subject"];
        let known = |id: &Value| {
            id.as_str()
                .and_then(|id| self.open.get(&key(acp_sid, id)))
                .cloned()
                .unwrap_or_default()
        };
        let call = match subject["type"].as_str() {
            Some("tool_call") => {
                let Some(update) = subject["toolCall"].as_object() else {
                    return;
                };
                let mut call = known(&subject["toolCall"]["toolCallId"]);
                patch(&mut call, update);
                call
            }
            Some("command") => {
                let mut call = known(&subject["toolCallId"]);
                let about = json!({
                    "toolCallId": subject["toolCallId"],
                    "kind": "execute",
                    "title": subject["command"],
                    "rawInput": { "command": subject["command"], "cwd": subject["cwd"] },
                });
                patch(&mut call, about.as_object().expect("an object"));
                call
            }
            _ => return,
        };
        request["toolCall"] = Value::Object(call);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn update(fields: Value) -> Value {
        let mut update = json!({ "sessionUpdate": "tool_call_update", "toolCallId": "t1" });
        let all = update.as_object_mut().unwrap();
        all.extend(fields.as_object().unwrap().clone());
        update
    }

    #[test]
    fn a_request_gets_the_whole_call_it_is_about() {
        let mut calls = ToolCalls::default();
        assert!(calls.note(
            "s",
            &update(json!({
                "name": "Bash", "title": "Terminal", "kind": "execute", "status": "pending",
                "locations": [{ "path": "/a" }], "_meta": { "a": 1, "b": 2 },
            }))
        ));
        assert!(!calls.note(
            "s",
            &update(json!({ "title": "ls", "locations": null, "_meta": { "b": null, "c": 3 } }))
        ));
        calls.note(
            "s",
            &json!({
                "sessionUpdate": "tool_call_content_chunk", "toolCallId": "t1",
                "content": { "type": "content" },
            }),
        );
        let subject = json!({
            "type": "tool_call",
            "toolCall": { "toolCallId": "t1", "rawInput": { "command": "ls" } },
        });
        let mut request = json!({ "title": "Run ls?", "subject": subject });
        calls.describe("s", &mut request);
        assert_eq!(
            request["toolCall"],
            json!({
                "toolCallId": "t1", "name": "Bash", "title": "ls", "kind": "execute",
                "status": "pending", "content": [{ "type": "content" }],
                "rawInput": { "command": "ls" }, "_meta": { "a": 1, "c": 3 },
            })
        );

        // The same id in another session is another call.
        calls.describe("child", &mut request);
        assert_eq!(request["toolCall"]["kind"], Value::Null);
    }

    #[test]
    fn a_call_that_is_over_is_dropped_but_not_new_again() {
        let mut calls = ToolCalls::default();
        assert!(calls.note("s", &update(json!({ "status": "in_progress" }))));
        assert!(!calls.note("s", &update(json!({ "status": "completed" }))));
        assert!(calls.open.is_empty());
        assert!(!calls.note(
            "s",
            &update(json!({ "title": "late", "status": "completed" }))
        ));
        assert!(calls.open.is_empty());
    }

    #[test]
    fn a_command_is_described_and_an_unknown_subject_is_not() {
        let calls = ToolCalls::default();
        let mut request = json!({
            "subject": { "type": "command", "command": "rm -r x", "cwd": "/p" },
        });
        calls.describe("s", &mut request);
        assert_eq!(request["toolCall"]["kind"], "execute");
        assert_eq!(request["toolCall"]["rawInput"]["command"], "rm -r x");

        for mut request in [
            json!({ "title": "Continue?" }),
            json!({ "subject": { "type": "_x" } }),
        ] {
            calls.describe("s", &mut request);
            assert!(request.get("toolCall").is_none());
        }
    }
}
