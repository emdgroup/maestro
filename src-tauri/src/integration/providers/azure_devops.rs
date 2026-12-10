use super::normalize_instance_url;
use crate::integration::issue_tracking_models::RemoteIssue;
use base64::Engine as _;

pub(crate) const AZDO_API_VERSION: &str = "7.0";

/// Normalize an Azure DevOps organization URL.
/// For cloud URLs (dev.azure.com), strips an accidental project segment:
/// `https://dev.azure.com/myorg/MyProject` → `https://dev.azure.com/myorg`
/// On-prem URLs are left intact (collection path is required and we can't
/// distinguish it from a project path without a network call).
/// Azure DevOps Services only serves HTTPS, so an `http://dev.azure.com` URL is upgraded rather
/// than sending the PAT in cleartext on the first request.
pub(crate) fn normalize_azdo_org_url(url: &str) -> String {
    let base = normalize_instance_url(url);
    let prefix = "https://dev.azure.com/";
    let Some(after_host) = base
        .strip_prefix(prefix)
        .or_else(|| base.strip_prefix("http://dev.azure.com/"))
    else {
        return base;
    };
    format!(
        "{prefix}{}",
        after_host.split('/').next().unwrap_or_default()
    )
}

fn html_to_markdown(html: &str) -> String {
    htmd::convert(html).unwrap_or_else(|_| html.to_string())
}

/// Azure DevOps takes a PAT as the password of an otherwise empty Basic credential. Bearer is for
/// Entra tokens and is not documented for a PAT.
pub(crate) fn make_azdo_auth(token: &str) -> String {
    let credentials = format!(":{}", token);
    format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD.encode(credentials.as_bytes())
    )
}

#[derive(serde::Serialize)]
struct WiqlRequest<'a> {
    query: &'a str,
}

#[derive(serde::Deserialize)]
struct WiqlResponse {
    #[serde(rename = "workItems")]
    work_items: Vec<WiqlWorkItemRef>,
}

#[derive(serde::Deserialize)]
struct WiqlWorkItemRef {
    id: i32,
}

#[derive(serde::Serialize)]
struct BatchRequest<'a> {
    ids: &'a [i32],
    fields: &'a [&'a str],
}

#[derive(serde::Deserialize)]
struct BatchResponse {
    value: Vec<WorkItemDetail>,
}

#[derive(serde::Deserialize)]
struct WorkItemDetail {
    id: i32,
    fields: WorkItemFields,
}

#[derive(serde::Deserialize)]
struct WorkItemFields {
    #[serde(rename = "System.Title")]
    title: String,
    #[serde(rename = "System.Description")]
    description: Option<String>,
    #[serde(rename = "System.WorkItemType")]
    work_item_type: Option<String>,
    #[serde(rename = "System.ChangedDate")]
    changed_date: Option<String>,
    #[serde(rename = "System.Tags")]
    tags: Option<String>,
    #[serde(rename = "Microsoft.VSTS.Common.Priority")]
    priority: Option<i32>,
}

const WIQL_FIELDS: &[&str] = &[
    "System.Id",
    "System.Title",
    "System.Description",
    "System.WorkItemType",
    "System.ChangedDate",
    "System.Tags",
    "Microsoft.VSTS.Common.Priority",
];

/// Fetch open work items from an Azure DevOps project.
///
/// Two requests because the API offers no single one: WIQL answers with work item ids and nothing
/// else, so the details come from a second POST to `workitemsbatch`. That endpoint caps a batch at
/// 200 ids, which is where the chunking comes from.
pub async fn fetch_issues(
    org_url: &str,
    project: &str,
    token: &str,
) -> Result<Vec<RemoteIssue>, String> {
    let base = normalize_azdo_org_url(org_url);
    let auth = make_azdo_auth(token);

    let client = super::http_client()?;

    // WIQL escapes a single quote inside a string literal by doubling it.
    let escaped_project = project.replace('\'', "''");
    let wiql_query = format!(
        "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = '{}' AND [System.State] <> 'Closed'",
        escaped_project
    );
    let encoded_project = urlencoding::encode(project);
    let wiql_url = format!(
        "{}/{}/_apis/wit/wiql?api-version={}",
        base, encoded_project, AZDO_API_VERSION
    );
    let wiql_response = client
        .post(&wiql_url)
        .header("Authorization", auth.clone())
        .json(&WiqlRequest { query: &wiql_query })
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    if !wiql_response.status().is_success() {
        let status = wiql_response.status();
        let body = wiql_response.text().await.unwrap_or_default();
        let body_hint = if body.is_empty() {
            String::new()
        } else {
            format!(" — {}", &body[..body.len().min(500)])
        };
        if status.as_u16() == 401 {
            return Err("Azure DevOps: invalid or expired credentials".to_string());
        }
        return Err(format!(
            "Azure DevOps: HTTP {}{}",
            status.as_u16(),
            body_hint
        ));
    }

    let wiql_result: WiqlResponse = wiql_response
        .json()
        .await
        .map_err(|e| format!("Failed to parse Azure DevOps WIQL response: {}", e))?;

    let ids: Vec<i32> = wiql_result.work_items.into_iter().map(|r| r.id).collect();

    if ids.is_empty() {
        return Ok(vec![]);
    }

    let batch_url = format!(
        "{}/{}/_apis/wit/workitemsbatch?api-version={}",
        base, encoded_project, AZDO_API_VERSION
    );
    let mut results: Vec<RemoteIssue> = Vec::new();

    for chunk in ids.chunks(200) {
        let batch_response = client
            .post(&batch_url)
            .header("Authorization", auth.clone())
            .json(&BatchRequest {
                ids: chunk,
                fields: WIQL_FIELDS,
            })
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e))?;

        if !batch_response.status().is_success() {
            let status = batch_response.status();
            let body = batch_response.text().await.unwrap_or_default();
            let body_hint = if body.is_empty() {
                String::new()
            } else {
                format!(" — {}", &body[..body.len().min(500)])
            };
            if status.as_u16() == 401 {
                return Err("Azure DevOps: invalid or expired credentials".to_string());
            }
            return Err(format!(
                "Azure DevOps: HTTP {}{}",
                status.as_u16(),
                body_hint
            ));
        }

        let batch_result: BatchResponse = batch_response
            .json()
            .await
            .map_err(|e| format!("Failed to parse Azure DevOps batch response: {}", e))?;

        for item in batch_result.value {
            let labels = item
                .fields
                .tags
                .map(|tags| tags.split("; ").map(|s| s.to_string()).collect())
                .unwrap_or_default();

            results.push(RemoteIssue {
                external_id: format!("azuredevops:{}", item.id),
                title: item.fields.title,
                body: item.fields.description.map(|h| html_to_markdown(&h)),
                url: format!("{}/{}/_workitems/edit/{}", base, encoded_project, item.id),
                labels,
                updated_at: item.fields.changed_date,
                priority: match item.fields.priority {
                    Some(1) => Some("Urgent".to_string()),
                    Some(2) => Some("High".to_string()),
                    Some(3) => Some("Medium".to_string()),
                    Some(4) => Some("Low".to_string()),
                    _ => None,
                },
                issue_type: item.fields.work_item_type,
            });
        }
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wiql_response_deserialization() {
        let json = r#"{"workItems":[{"id":42},{"id":43}]}"#;
        let resp: WiqlResponse = serde_json::from_str(json).unwrap();
        assert_eq!(resp.work_items.len(), 2);
        assert_eq!(resp.work_items[0].id, 42);
    }

    #[test]
    fn test_batch_response_deserialization() {
        let json = r#"{"value":[{"id":42,"fields":{"System.Title":"Fix bug","System.Description":null,"System.ChangedDate":"2024-01-01T00:00:00Z","System.Tags":null}}]}"#;
        let resp: BatchResponse = serde_json::from_str(json).unwrap();
        assert_eq!(resp.value.len(), 1);
        assert_eq!(resp.value[0].fields.title, "Fix bug");
        assert_eq!(resp.value[0].fields.description, None);
    }

    #[test]
    fn test_normalize_azdo_strips_trailing_slash() {
        assert_eq!(
            normalize_azdo_org_url("https://dev.azure.com/myorg/"),
            "https://dev.azure.com/myorg"
        );
    }

    #[test]
    fn test_normalize_azdo_strips_project_segment() {
        assert_eq!(
            normalize_azdo_org_url("https://dev.azure.com/myorg/MyProject"),
            "https://dev.azure.com/myorg"
        );
    }

    #[test]
    fn test_normalize_azdo_preserves_clean_cloud_url() {
        assert_eq!(
            normalize_azdo_org_url("https://dev.azure.com/myorg"),
            "https://dev.azure.com/myorg"
        );
    }

    #[test]
    fn test_normalize_azdo_upgrades_cloud_url_to_https() {
        assert_eq!(
            normalize_azdo_org_url("http://dev.azure.com/myorg/MyProject"),
            "https://dev.azure.com/myorg"
        );
        assert_eq!(
            normalize_azdo_org_url("http://dev.azure.com/myorg"),
            "https://dev.azure.com/myorg"
        );
    }

    #[test]
    fn test_normalize_azdo_preserves_onprem_collection_path() {
        assert_eq!(
            normalize_azdo_org_url("https://tfs.company.com/tfs/DefaultCollection"),
            "https://tfs.company.com/tfs/DefaultCollection"
        );
    }

    #[test]
    fn test_normalize_azdo_adds_scheme() {
        assert_eq!(
            normalize_azdo_org_url("dev.azure.com/myorg"),
            "https://dev.azure.com/myorg"
        );
    }

    #[test]
    fn test_tags_split() {
        let tags = Some("backend; urgent".to_string());
        let labels: Vec<String> = tags
            .map(|t| t.split("; ").map(|s| s.to_string()).collect())
            .unwrap_or_default();
        assert_eq!(labels, vec!["backend", "urgent"]);
    }

    #[test]
    fn test_id_chunking() {
        let ids: Vec<i32> = (1..=201).collect();
        let chunks: Vec<&[i32]> = ids.chunks(200).collect();
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[0].len(), 200);
        assert_eq!(chunks[1].len(), 1);
    }
}
