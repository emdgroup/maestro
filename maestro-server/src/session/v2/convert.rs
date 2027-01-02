//! Between v2's shapes and the ones the rest of the server works with.

use std::path::Path;

use acp::{v1, v2};
use agent_client_protocol as acp;
use maestro_protocol::{AuthMethodInfo, PromptCapabilitiesInfo};
use serde_json::Value;

use crate::mcp_config::McpTransportSupport;
use crate::sessions::AgentCapabilities;

/// The config options under v1's names, `id` and `group` for v2's `configId` and `groupId`. Nothing
/// else about them differs. An option of a kind this build does not know is left out.
pub(super) fn config_options(
    options: &[v2::schema::SessionConfigOption],
) -> Vec<v1::schema::SessionConfigOption> {
    fn rename(value: &mut Value, from: &str, to: &str) {
        if let Some(fields) = value.as_object_mut() {
            if let Some(id) = fields.remove(from) {
                fields.insert(to.to_string(), id);
            }
        }
    }
    options
        .iter()
        .filter_map(|option| {
            let mut option = serde_json::to_value(option).ok()?;
            rename(&mut option, "configId", "id");
            for group in option
                .get_mut("options")
                .and_then(Value::as_array_mut)
                .into_iter()
                .flatten()
            {
                rename(group, "groupId", "group");
            }
            serde_json::from_value(option).ok()
        })
        .collect()
}

/// The MCP servers as v2 takes them, and why each one missing was left out. A command has to be an
/// absolute path, so one given by name is looked up here, from `cwd`, as the agent would have.
pub(super) fn mcp_servers(
    servers: Vec<v1::schema::McpServer>,
    stdio: bool,
    cwd: &str,
) -> (Vec<v2::schema::McpServer>, Vec<String>) {
    use v1::schema::McpServer as From;
    use v2::schema::{EnvVariable, HttpHeader, McpServer, McpServerHttp, McpServerStdio};
    let mut kept = Vec::new();
    let mut skipped = Vec::new();
    for server in servers {
        match server {
            From::Stdio(s) if !stdio => {
                skipped.push(format!("{}: this agent takes no stdio MCP servers", s.name));
            }
            From::Stdio(s) => match absolute(&s.command, cwd) {
                Some(command) => {
                    let env = s.env.into_iter().map(|v| EnvVariable::new(v.name, v.value));
                    kept.push(McpServer::Stdio(
                        McpServerStdio::new(s.name, command)
                            .args(s.args)
                            .env(env.collect()),
                    ));
                }
                None => {
                    let command = s.command.display();
                    skipped.push(format!("{}: {command} was not found", s.name));
                }
            },
            From::Http(s) => {
                let headers = s
                    .headers
                    .into_iter()
                    .map(|h| HttpHeader::new(h.name, h.value));
                kept.push(McpServer::Http(
                    McpServerHttp::new(s.name, s.url).headers(headers.collect()),
                ));
            }
            // `McpTransportSupport::sse` is off for a v2 agent, so none is asked for.
            other => skipped.push(format!("{other:?}: has no ACP v2 equivalent")),
        }
    }
    (kept, skipped)
}

fn absolute(command: &Path, cwd: &str) -> Option<std::path::PathBuf> {
    if command.is_absolute() {
        return Some(command.to_path_buf());
    }
    which::which_in(command, std::env::var_os("PATH"), cwd).ok()
}

/// What the agent said it can do. `None` when it has no sessions, which leaves nothing to use.
pub(super) fn capabilities(init: &v2::schema::InitializeResponse) -> Option<AgentCapabilities> {
    let session = init.capabilities.session.as_ref()?;
    let prompt = session.prompt.as_ref();
    let auth_methods: Vec<_> = init.auth_methods.iter().filter_map(auth_method).collect();
    Some(AgentCapabilities {
        prompt_capabilities: Some(PromptCapabilitiesInfo {
            embedded_context: prompt.is_some_and(|p| p.embedded_context.is_some()),
            image: prompt.is_some_and(|p| p.image.is_some()),
            audio: prompt.is_some_and(|p| p.audio.is_some()),
        }),
        // Every v2 agent with sessions has to support these three.
        supports_session_list: true,
        supports_session_load: true,
        supports_session_close: true,
        supports_session_delete: session.delete.is_some(),
        // So does one with ways to sign in, for signing out.
        supports_auth_logout: !init.auth_methods.is_empty(),
        auth_methods,
        supports_auth_status: init
            .capabilities
            .auth
            .as_ref()
            .is_some_and(|auth| auth.status.is_some()),
        mcp_transports: McpTransportSupport {
            http: session.mcp.as_ref().is_some_and(|mcp| mcp.http.is_some()),
            sse: false,
        },
        supports_additional_directories: session.additional_directories.is_some(),
        supports_system_prompt: session.system_prompt.is_some(),
        supports_options: session.options.is_some(),
    })
}

fn auth_method(method: &v2::schema::AuthMethod) -> Option<AuthMethodInfo> {
    use v2::schema::AuthMethod;
    match method {
        AuthMethod::Agent(m) => Some(AuthMethodInfo {
            id: m.method_id.to_string(),
            name: m.name.clone(),
            description: m.description.clone(),
            method_type: "agent".to_string(),
            args: Vec::new(),
            env: Vec::new(),
            terminal_cmd: None,
        }),
        AuthMethod::Terminal(m) => Some(AuthMethodInfo {
            id: m.method_id.to_string(),
            name: m.name.clone(),
            description: m.description.clone(),
            method_type: "terminal".to_string(),
            args: m.args.clone(),
            env: m
                .env
                .iter()
                .map(|v| (v.name.clone(), v.value.clone()))
                .collect(),
            terminal_cmd: None,
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::command_loop::{models_from_config_options, serialize_config_options};
    use serde_json::json;

    #[test]
    fn config_options_get_the_names_everything_else_reads() {
        let sent: Vec<v2::schema::SessionConfigOption> = serde_json::from_value(json!([
            {
                "configId": "model", "name": "Model", "category": "model", "type": "select",
                "currentValue": "b",
                "options": [{ "groupId": "g", "name": "G", "options": [
                    { "value": "a", "name": "A" }, { "value": "b", "name": "B" },
                ] }],
            },
            { "configId": "fast", "name": "Fast", "type": "boolean", "currentValue": true },
            { "configId": "new", "name": "New", "type": "_slider", "currentValue": 3 },
        ]))
        .unwrap();
        let options = config_options(&sent);
        let models = models_from_config_options(&options).unwrap();
        assert_eq!(models.current_model_id, "b");
        assert_eq!(models.available_models.len(), 2);
        let sent = serialize_config_options(&options);
        assert_eq!(sent.len(), 2);
        assert_eq!(sent[0]["id"], "model");
        assert_eq!(sent[0]["options"][0]["group"], "g");
        assert_eq!(
            sent[1],
            json!({ "id": "fast", "name": "Fast", "type": "boolean", "currentValue": true })
        );
    }

    #[test]
    fn a_stdio_server_gets_an_absolute_command_or_is_left_out() {
        let exe = std::env::current_exe().unwrap();
        let dir = exe.parent().unwrap().to_str().unwrap();
        let relative = format!("./{}", exe.file_name().unwrap().to_str().unwrap());
        let servers = || {
            serde_json::from_value::<Vec<v1::schema::McpServer>>(json!([
                { "name": "absolute", "command": exe, "args": ["x"], "env": [] },
                { "name": "relative", "command": relative, "args": [],
                  "env": [{ "name": "K", "value": "V" }] },
                { "name": "missing", "command": "no-such-command-here", "args": [], "env": [] },
                { "type": "http", "name": "web", "url": "https://x.test",
                  "headers": [{ "name": "H", "value": "V" }] },
            ]))
            .unwrap()
        };
        let (kept, skipped) = mcp_servers(servers(), true, dir);
        let kept = serde_json::to_value(kept).unwrap();
        assert_eq!(kept[0]["type"], "stdio");
        assert_eq!(kept[0]["command"], json!(exe));
        assert!(Path::new(kept[1]["command"].as_str().unwrap()).is_absolute());
        assert_eq!(kept[1]["env"], json!([{ "name": "K", "value": "V" }]));
        assert_eq!(kept[2]["headers"], json!([{ "name": "H", "value": "V" }]));
        assert_eq!(skipped, ["missing: no-such-command-here was not found"]);

        let (kept, skipped) = mcp_servers(servers(), false, dir);
        assert_eq!((kept.len(), skipped.len()), (1, 3));
    }
}
