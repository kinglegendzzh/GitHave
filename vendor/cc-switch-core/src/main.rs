use cc_switch_lib::{
    AppState, AppType, Database, McpServer, McpService, Provider, ProviderService, SkillService,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;

const SCHEMA_VERSION: u8 = 1;
const MAX_FRAME_BYTES: usize = 1024 * 1024;
const READ_OPERATIONS: &[&str] = &[
    "system.ping",
    "system.snapshot",
    "providers.list",
    "mcp.list",
    "skills.list",
    "database.snapshots.list",
];
const MUTATION_OPERATIONS: &[&str] = &[
    "providers.add",
    "providers.update",
    "providers.delete",
    "providers.switch",
    "mcp.upsert",
    "mcp.delete",
    "mcp.toggle",
    "skills.uninstall",
    "skills.backups.restore",
    "database.snapshots.create",
    "database.snapshots.restore",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    schema_version: u8,
    request_id: String,
    operation: String,
    expected_generation: Option<u64>,
    payload: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Response {
    schema_version: u8,
    request_id: String,
    status: &'static str,
    generation: u64,
    result: Option<Value>,
    error: Option<ErrorBody>,
}

#[derive(Serialize)]
struct ErrorBody {
    code: &'static str,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Empty {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AppPayload {
    app: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProviderAddPayload {
    app: String,
    provider: Provider,
    add_to_live: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProviderUpdatePayload {
    app: String,
    original_id: Option<String>,
    provider: Provider,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AppIdPayload {
    app: String,
    id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct McpUpsertPayload {
    server: McpServer,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdPayload {
    id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct McpTogglePayload {
    id: String,
    app: String,
    enabled: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SkillRestorePayload {
    backup_id: String,
    app: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SnapshotRestorePayload {
    id: String,
}

struct Core {
    state: AppState,
    generation: u64,
    data_root: PathBuf,
    poisoned: bool,
}

fn valid_identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._:-".contains(&byte))
}

fn valid_snapshot_id(value: &str) -> bool {
    value.starts_with("snapshot-")
        && value.ends_with(".sql")
        && valid_identifier(value.trim_end_matches(".sql"))
}

fn parse_payload<T: for<'de> Deserialize<'de>>(value: Value) -> Result<T, &'static str> {
    serde_json::from_value(value).map_err(|_| "CC_SWITCH_CORE_INVALID_REQUEST")
}

fn parse_app(value: &str) -> Result<AppType, &'static str> {
    AppType::from_str(value).map_err(|_| "CC_SWITCH_CORE_INVALID_REQUEST")
}

fn selected_fields(value: Value, allowed: &[&str]) -> Value {
    match value {
        Value::Object(mut object) => {
            object.retain(|key, _| allowed.contains(&key.as_str()));
            Value::Object(object)
        }
        _ => Value::Null,
    }
}

fn provider_summaries(value: Value) -> Value {
    let allowed = [
        "id",
        "name",
        "websiteUrl",
        "category",
        "createdAt",
        "sortIndex",
        "notes",
        "icon",
        "iconColor",
        "inFailoverQueue",
    ];
    match value {
        Value::Object(object) => Value::Array(
            object
                .into_values()
                .map(|provider| selected_fields(provider, &allowed))
                .collect(),
        ),
        _ => Value::Array(Vec::new()),
    }
}

fn mcp_summaries(value: Value) -> Value {
    let allowed = ["id", "name", "apps"];
    match value {
        Value::Object(object) => Value::Array(
            object
                .into_values()
                .map(|server| selected_fields(server, &allowed))
                .collect(),
        ),
        _ => Value::Array(Vec::new()),
    }
}

fn skill_summaries(value: Value) -> Value {
    let allowed = ["id", "name", "description", "version", "apps", "repoOwner", "repoName"];
    match value {
        Value::Array(values) => Value::Array(
            values
                .into_iter()
                .map(|skill| selected_fields(skill, &allowed))
                .collect(),
        ),
        _ => Value::Array(Vec::new()),
    }
}

fn generation_path(root: &Path) -> PathBuf {
    root.join("githave-core-generation.json")
}

fn read_generation(root: &Path) -> Result<u64, &'static str> {
    let path = generation_path(root);
    if root.join(".githave-core-generation.tmp").exists() {
        return Err("CC_SWITCH_CORE_RECOVERY_REQUIRED");
    }
    if !path.exists() {
        return Ok(1);
    }
    let value: Value = serde_json::from_slice(
        &fs::read(path).map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?,
    )
    .map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?;
    let object = value
        .as_object()
        .ok_or("CC_SWITCH_CORE_STATE_INVALID")?;
    if object.len() != 1 {
        return Err("CC_SWITCH_CORE_STATE_INVALID");
    }
    object
        .get("generation")
        .and_then(Value::as_u64)
        .filter(|generation| *generation >= 1)
        .ok_or("CC_SWITCH_CORE_STATE_INVALID")
}

fn prepare_generation(root: &Path, generation: u64) -> Result<(), &'static str> {
    let temporary = root.join(".githave-core-generation.tmp");
    let bytes = serde_json::to_vec(&json!({ "generation": generation }))
        .map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?;
    {
        let mut file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&temporary)
            .map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?;
    }
    Ok(())
}

fn commit_generation(root: &Path) -> Result<(), &'static str> {
    let path = generation_path(root);
    let temporary = root.join(".githave-core-generation.tmp");
    fs::rename(&temporary, &path).map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?;
    let directory = OpenOptions::new()
        .read(true)
        .open(root)
        .map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")?;
    directory
        .sync_all()
        .map_err(|_| "CC_SWITCH_CORE_STATE_INVALID")
}

fn snapshot_root(root: &Path) -> PathBuf {
    root.join("githave-snapshots")
}

fn list_snapshots(root: &Path) -> Result<Value, &'static str> {
    let snapshots = snapshot_root(root);
    fs::create_dir_all(&snapshots).map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
    let mut entries = Vec::new();
    for entry in fs::read_dir(snapshots).map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")? {
        let entry = entry.map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
        let file_type = entry
            .file_type()
            .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
        let id = entry.file_name().to_string_lossy().to_string();
        if file_type.is_file() && valid_snapshot_id(&id) {
            entries.push(id);
        }
    }
    entries.sort();
    Ok(json!(entries))
}

impl Core {
    fn new(data_root: PathBuf) -> Result<Self, &'static str> {
        let database = Arc::new(Database::init().map_err(|_| "CC_SWITCH_CORE_INIT_FAILED")?);
        let state = AppState::new(database);
        let generation = read_generation(&data_root)?;
        Ok(Self {
            state,
            generation,
            data_root,
            poisoned: false,
        })
    }

    fn snapshot(&self) -> Result<Value, &'static str> {
        let apps = ["claude", "codex", "opencode", "pi", "hermes"];
        let mut providers = Map::new();
        for app in apps {
            let count = ProviderService::list(&self.state, parse_app(app)?)
                .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?
                .len();
            providers.insert(app.to_string(), json!(count));
        }
        let mcp = McpService::get_all_servers(&self.state)
            .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?
            .len();
        let skills = SkillService::get_all_installed(&self.state.db)
            .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?
            .len();
        Ok(json!({
            "providers": providers,
            "mcpServers": mcp,
            "skills": skills,
            "snapshots": list_snapshots(&self.data_root)?.as_array().map_or(0, Vec::len)
        }))
    }

    fn read(&self, operation: &str, payload: Value) -> Result<Value, &'static str> {
        match operation {
            "system.ping" => {
                let _: Empty = parse_payload(payload)?;
                Ok(json!({ "service": "githave-cc-switch-core", "version": "1.0.0" }))
            }
            "system.snapshot" => {
                let _: Empty = parse_payload(payload)?;
                self.snapshot()
            }
            "providers.list" => {
                let input: AppPayload = parse_payload(payload)?;
                let providers = ProviderService::list(&self.state, parse_app(&input.app)?)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                Ok(provider_summaries(
                    serde_json::to_value(providers)
                        .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?,
                ))
            }
            "mcp.list" => {
                let _: Empty = parse_payload(payload)?;
                let servers = McpService::get_all_servers(&self.state)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                Ok(mcp_summaries(
                    serde_json::to_value(servers)
                        .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?,
                ))
            }
            "skills.list" => {
                let _: Empty = parse_payload(payload)?;
                let skills = SkillService::get_all_installed(&self.state.db)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                Ok(skill_summaries(
                    serde_json::to_value(skills)
                        .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?,
                ))
            }
            "database.snapshots.list" => {
                let _: Empty = parse_payload(payload)?;
                list_snapshots(&self.data_root)
            }
            _ => Err("CC_SWITCH_CORE_UNKNOWN_OPERATION"),
        }
    }

    fn mutate_operation(&mut self, operation: &str, payload: Value) -> Result<Value, &'static str> {
        let result = match operation {
            "providers.add" => {
                let input: ProviderAddPayload = parse_payload(payload)?;
                let changed = ProviderService::add(
                    &self.state,
                    parse_app(&input.app)?,
                    input.provider,
                    input.add_to_live,
                )
                .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": changed })
            }
            "providers.update" => {
                let input: ProviderUpdatePayload = parse_payload(payload)?;
                let changed = ProviderService::update(
                    &self.state,
                    parse_app(&input.app)?,
                    input.original_id.as_deref(),
                    input.provider,
                )
                .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": changed })
            }
            "providers.delete" => {
                let input: AppIdPayload = parse_payload(payload)?;
                ProviderService::delete(&self.state, parse_app(&input.app)?, &input.id)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            "providers.switch" => {
                let input: AppIdPayload = parse_payload(payload)?;
                ProviderService::switch(&self.state, parse_app(&input.app)?, &input.id)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            "mcp.upsert" => {
                let input: McpUpsertPayload = parse_payload(payload)?;
                McpService::upsert_server(&self.state, input.server)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            "mcp.delete" => {
                let input: IdPayload = parse_payload(payload)?;
                let changed = McpService::delete_server(&self.state, &input.id)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": changed })
            }
            "mcp.toggle" => {
                let input: McpTogglePayload = parse_payload(payload)?;
                McpService::toggle_app(
                    &self.state,
                    &input.id,
                    parse_app(&input.app)?,
                    input.enabled,
                )
                .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            "skills.uninstall" => {
                let input: IdPayload = parse_payload(payload)?;
                SkillService::uninstall(&self.state.db, &input.id)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            "skills.backups.restore" => {
                let input: SkillRestorePayload = parse_payload(payload)?;
                SkillService::restore_from_backup(
                    &self.state.db,
                    &input.backup_id,
                    &parse_app(&input.app)?,
                )
                .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            "database.snapshots.create" => {
                let _: Empty = parse_payload(payload)?;
                let id = format!("snapshot-{:020}.sql", self.generation);
                let snapshots = snapshot_root(&self.data_root);
                fs::create_dir_all(&snapshots)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                let path = snapshots.join(&id);
                self.state
                    .db
                    .export_sql(&path)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "id": id })
            }
            "database.snapshots.restore" => {
                let input: SnapshotRestorePayload = parse_payload(payload)?;
                if !valid_snapshot_id(&input.id) {
                    return Err("CC_SWITCH_CORE_INVALID_REQUEST");
                }
                let path = snapshot_root(&self.data_root).join(input.id);
                self.state
                    .db
                    .import_sql(&path)
                    .map_err(|_| "CC_SWITCH_CORE_OPERATION_FAILED")?;
                json!({ "changed": true })
            }
            _ => return Err("CC_SWITCH_CORE_UNKNOWN_OPERATION"),
        };
        Ok(result)
    }

    fn mutate(&mut self, operation: &str, payload: Value) -> Result<Value, &'static str> {
        let next_generation = self
            .generation
            .checked_add(1)
            .ok_or("CC_SWITCH_CORE_STATE_INVALID")?;
        prepare_generation(&self.data_root, next_generation)?;
        let result = match self.mutate_operation(operation, payload) {
            Ok(result) => result,
            Err(error) => {
                let _ = fs::remove_file(self.data_root.join(".githave-core-generation.tmp"));
                return Err(error);
            }
        };
        if let Err(error) = commit_generation(&self.data_root) {
            self.poisoned = true;
            return Err(error);
        }
        self.generation = next_generation;
        Ok(result)
    }

    fn handle(&mut self, request: Request) -> Response {
        let request_id = request.request_id.clone();
        let failure = |generation, code| error_response(&request_id, generation, code);
        if request.schema_version != SCHEMA_VERSION || !valid_identifier(&request.request_id) {
            return failure(self.generation, "CC_SWITCH_CORE_INVALID_REQUEST");
        }
        if self.poisoned {
            return failure(self.generation, "CC_SWITCH_CORE_RECOVERY_REQUIRED");
        }
        let result = if READ_OPERATIONS.contains(&request.operation.as_str()) {
            if request.expected_generation.is_some() {
                return failure(self.generation, "CC_SWITCH_CORE_INVALID_REQUEST");
            }
            self.read(&request.operation, request.payload)
        } else if MUTATION_OPERATIONS.contains(&request.operation.as_str()) {
            if request.expected_generation != Some(self.generation) {
                return failure(self.generation, "CC_SWITCH_CORE_GENERATION_MISMATCH");
            }
            self.mutate(&request.operation, request.payload)
        } else {
            Err("CC_SWITCH_CORE_UNKNOWN_OPERATION")
        };
        match result {
            Ok(value) => Response {
                schema_version: SCHEMA_VERSION,
                request_id,
                status: "ok",
                generation: self.generation,
                result: Some(value),
                error: None,
            },
            Err(code) => failure(self.generation, code),
        }
    }
}

fn error_response(request_id: &str, generation: u64, code: &'static str) -> Response {
    Response {
        schema_version: SCHEMA_VERSION,
        request_id: request_id.to_string(),
        status: "error",
        generation,
        result: None,
        error: Some(ErrorBody { code }),
    }
}

fn read_bounded_line<R: BufRead>(reader: &mut R) -> io::Result<Option<Vec<u8>>> {
    let mut output = Vec::new();
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return if output.is_empty() { Ok(None) } else { Ok(Some(output)) };
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let consumed = newline.map_or(available.len(), |index| index + 1);
        let content_len = newline.unwrap_or(available.len());
        if output.len() + content_len > MAX_FRAME_BYTES {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "frame too large"));
        }
        output.extend_from_slice(&available[..content_len]);
        reader.consume(consumed);
        if newline.is_some() {
            return Ok(Some(output));
        }
    }
}

fn data_root() -> Result<PathBuf, &'static str> {
    let raw = std::env::var("CC_SWITCH_TEST_HOME")
        .map_err(|_| "CC_SWITCH_CORE_PRIVATE_ROOT_REQUIRED")?;
    let path = PathBuf::from(raw);
    if !path.is_absolute() {
        return Err("CC_SWITCH_CORE_PRIVATE_ROOT_REQUIRED");
    }
    fs::create_dir_all(&path).map_err(|_| "CC_SWITCH_CORE_PRIVATE_ROOT_REQUIRED")?;
    path.canonicalize()
        .map_err(|_| "CC_SWITCH_CORE_PRIVATE_ROOT_REQUIRED")
}

fn run() -> Result<(), &'static str> {
    let data_root = data_root()?;
    let mut core = Core::new(data_root)?;
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = BufWriter::new(stdout.lock());
    loop {
        let line = read_bounded_line(&mut reader).map_err(|_| "CC_SWITCH_CORE_FRAME_INVALID")?;
        let Some(line) = line else { return Ok(()) };
        let request: Request = serde_json::from_slice(&line)
            .map_err(|_| "CC_SWITCH_CORE_FRAME_INVALID")?;
        let response = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| core.handle(request)))
            .map_err(|_| "CC_SWITCH_CORE_PANIC")?;
        serde_json::to_writer(&mut writer, &response)
            .map_err(|_| "CC_SWITCH_CORE_WRITE_FAILED")?;
        writer
            .write_all(b"\n")
            .and_then(|_| writer.flush())
            .map_err(|_| "CC_SWITCH_CORE_WRITE_FAILED")?;
    }
}

fn main() {
    std::panic::set_hook(Box::new(|_| {}));
    if run().is_err() {
        std::process::exit(70);
    }
}
