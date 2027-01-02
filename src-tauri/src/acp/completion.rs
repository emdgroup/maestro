//! Strips the completion marker an agent ends its work with from what the user sees. The marker
//! and the review loop's cap are `maestro_protocol::completion`'s; the daemon decides what a turn
//! ending means (`maestro-server/src/turn.rs`).

use maestro_protocol::completion::{CompletionMarkerFilter, COMPLETION_MARKER};

/// Strip the completion marker from an `agent_message_chunk` payload, and from ACP v2's
/// `agent_message`, which holds a whole message.
///
/// Returns the modified payload — `None` when the chunk was nothing but a marker and there is
/// no longer anything to forward. Non-chunk payloads pass through untouched. Display only: the
/// daemon reads the marker itself to decide the turn.
///
/// Mirrors `extract_canvas_fences_from_payload` in `canvas.rs`, which solves the same problem for
/// canvas fences.
pub(crate) fn strip_completion_marker_from_payload(
    payload: serde_json::Value,
    completion_filter: &std::sync::Arc<std::sync::Mutex<CompletionMarkerFilter>>,
) -> Option<serde_json::Value> {
    match payload.get("sessionUpdate").and_then(|v| v.as_str()) {
        Some("agent_message_chunk") => {}
        Some("agent_message") => return Some(strip_whole_message(payload)),
        _ => return Some(payload),
    }

    let chunk_text = match payload
        .get("content")
        .and_then(|c| c.get("text"))
        .and_then(|t| t.as_str())
    {
        Some(text) => text.to_string(),
        None => return Some(payload),
    };

    let remaining_text = match completion_filter.lock() {
        Ok(mut filter) => filter.process_chunk(&chunk_text).0,
        Err(_) => return Some(payload),
    };

    if remaining_text.is_empty() {
        return None;
    }

    let mut updated = payload;
    if let Some(content) = updated.get_mut("content") {
        if let Some(text_field) = content.get_mut("text") {
            *text_field = serde_json::Value::String(remaining_text);
        }
    }
    Some(updated)
}

fn strip_whole_message(mut payload: serde_json::Value) -> serde_json::Value {
    let blocks = payload.get_mut("content").and_then(|c| c.as_array_mut());
    for block in blocks.into_iter().flatten() {
        if let Some(serde_json::Value::String(text)) = block.get_mut("text") {
            *text = text.replace(COMPLETION_MARKER, "");
        }
    }
    payload
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_whole_message_loses_the_marker_and_keeps_the_rest() {
        let filter = Default::default();
        let message = json!({
            "sessionUpdate": "agent_message",
            "messageId": "m1",
            "content": [
                { "type": "text", "text": format!("Done.\n{COMPLETION_MARKER}") },
                { "type": "image", "data": "AA==" },
            ],
        });
        let shown = strip_completion_marker_from_payload(message, &filter).unwrap();
        assert_eq!(
            shown["content"],
            json!([{ "type": "text", "text": "Done.\n" }, { "type": "image", "data": "AA==" }])
        );

        let cleared = json!({ "sessionUpdate": "agent_message", "content": null });
        let shown = strip_completion_marker_from_payload(cleared.clone(), &filter);
        assert_eq!(shown, Some(cleared));
    }
}
