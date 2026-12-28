//! What the other AI tools on this Mac are doing right now.
//!
//! The hub in the web interface only knows the work it dispatched itself. The
//! rest happens next to it: T3 Code threads, Claude Code sessions, the Claude
//! and Grok Bot apps, a chat left open in a browser tab. All of that leaves
//! traces on this machine, and this module reads them — nothing more.
//!
//! Read-only and local on purpose. No conversation text is opened, only the
//! registries the tools keep about themselves: a title, a folder, a status.
//! The snapshot goes to the window that asked and is stored nowhere.
//!
//! What a source can tell differs, and the interface has to say so:
//! T3 Code and Claude Code report busy or idle. A plain app or a browser tab
//! only reports that it is open.

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    /// `t3`, `claude-code`, `app` or `browser`.
    pub source: &'static str,
    /// What a person calls the place this runs in.
    pub tool: String,
    pub title: String,
    /// Project or folder name. Never a full path: the window needs a label.
    pub place: Option<String>,
    /// `busy`, `waiting`, `idle` or `open`.
    pub status: &'static str,
    /// Milliseconds since the epoch of the last status change, where known.
    pub since: Option<u64>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub key: &'static str,
    pub name: &'static str,
    /// `ok`, `missing`, `error` or `off`.
    pub state: &'static str,
    pub note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub scanned_at: u64,
    pub sources: Vec<Source>,
    pub sessions: Vec<Session>,
}

// --- Running a helper without hanging on it ----------------------------------

/// Output of a command, or `None` when it fails or takes too long.
///
/// The timeout matters for `osascript`: while macOS shows its permission
/// dialog the call simply does not return. stdout is drained on its own
/// thread, because a full pipe would block the child and look like a timeout.
fn run(program: &str, args: &[&str], limit: Duration) -> Option<(bool, String)> {
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    // Bytes, not text: one process path that is not valid UTF-8 must not
    // turn the whole list into nothing.
    let reader = thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stdout.read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).into_owned()
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if started.elapsed() < limit => thread::sleep(Duration::from_millis(30)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let text = reader.join().unwrap_or_default();
    status.map(|status| (status.success(), text))
}

#[derive(Debug, Clone, PartialEq)]
pub struct Process {
    pub pid: u32,
    /// Seconds since it started.
    pub age: u64,
    /// Path of the executable.
    pub command: String,
}

/// The processes of this user, or `None` when `ps` did not answer.
///
/// Only this user's: an app that another logged-in account has open is not
/// open here, and asking it for its tabs would start a second copy.
fn processes() -> Option<Vec<Process>> {
    run(
        "/bin/ps",
        &["-xo", "pid=,etime=,comm="],
        Duration::from_secs(3),
    )
    .filter(|(ok, _)| *ok)
    .map(|(_, text)| parse_processes(&text))
}

/// `[[dd-]hh:]mm:ss`, the way `ps` prints how long a process has been running.
fn parse_elapsed(text: &str) -> Option<u64> {
    let (days, clock) = match text.split_once('-') {
        Some((days, clock)) => (days.parse::<u64>().ok()?, clock),
        None => (0, text),
    };
    let mut seconds = 0u64;
    for part in clock.split(':') {
        seconds = seconds * 60 + part.parse::<u64>().ok()?;
    }
    Some(days * 86_400 + seconds)
}

fn parse_processes(text: &str) -> Vec<Process> {
    text.lines()
        .filter_map(|line| {
            let (pid, rest) = line.trim_start().split_once(char::is_whitespace)?;
            let (age, command) = rest.trim_start().split_once(char::is_whitespace)?;
            Some(Process {
                pid: pid.parse().ok()?,
                age: parse_elapsed(age)?,
                command: command.trim().to_string(),
            })
        })
        .collect()
}

fn runs(processes: &[Process], needle: &str) -> bool {
    processes.iter().any(|p| p.command.contains(needle))
}

fn folder_name(path: &str) -> Option<String> {
    Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .filter(|name| !name.is_empty())
}

// --- Claude Code -------------------------------------------------------------

/// Where a Claude Code session was started from, in words.
fn entrypoint_label(entrypoint: &str) -> String {
    match entrypoint {
        "claude-desktop" => "Claude Code · Claude-App".into(),
        "t3-code" => "Claude Code · T3 Code".into(),
        "cli" | "" => "Claude Code · Terminal".into(),
        "claude-vscode" => "Claude Code · VS Code".into(),
        other => format!("Claude Code · {other}"),
    }
}

/// One entry of `~/.claude/sessions`. A file whose process is gone is a
/// leftover and not a session.
///
/// `born` maps a pid to the moment its process started, in milliseconds. After
/// a crash or a restart the file stays behind and its pid is handed to
/// something else sooner or later. The session wrote down when it began, and a
/// process that is younger than that cannot be the one that wrote the file.
fn claude_session(value: &Value, born: &HashMap<u32, u64>, skip_t3: bool) -> Option<Session> {
    let pid = u32::try_from(value.get("pid")?.as_u64()?).ok()?;
    let process_start = *born.get(&pid)?;
    if let Some(session_start) = value.get("startedAt").and_then(Value::as_u64) {
        // `ps` counts in whole seconds, so allow for that and a little more.
        if process_start > session_start + 10_000 {
            return None;
        }
    }
    let entrypoint = value
        .get("entrypoint")
        .and_then(Value::as_str)
        .unwrap_or("");
    // T3 Code lists these threads itself, with the title the user gave them.
    if skip_t3 && entrypoint == "t3-code" {
        return None;
    }
    let place = value
        .get("cwd")
        .and_then(Value::as_str)
        .and_then(folder_name);
    let title = value
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .or_else(|| place.clone())
        .unwrap_or_else(|| "Sitzung ohne Titel".into());
    let status = match value.get("status").and_then(Value::as_str) {
        Some("busy") => "busy",
        // Stopped to ask its person something.
        Some("waiting") => "waiting",
        _ => "idle",
    };
    let since = value
        .get("statusUpdatedAt")
        .or_else(|| value.get("updatedAt"))
        .and_then(Value::as_u64);
    Some(Session {
        source: "claude-code",
        tool: entrypoint_label(entrypoint),
        title,
        place,
        status,
        since,
    })
}

fn claude_sessions(home: &Path, born: &HashMap<u32, u64>, skip_t3: bool) -> (Source, Vec<Session>) {
    let dir = home.join(".claude/sessions");
    let name = "Claude Code";
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return (
            Source {
                key: "claude-code",
                name,
                state: "missing",
                note: "Keine Sitzungsliste gefunden.".into(),
            },
            Vec::new(),
        );
    };
    let sessions: Vec<Session> = entries
        .flatten()
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "json"))
        .filter_map(|entry| std::fs::read_to_string(entry.path()).ok())
        .filter_map(|text| serde_json::from_str::<Value>(&text).ok())
        .filter_map(|value| claude_session(&value, born, skip_t3))
        .collect();
    (
        Source {
            key: "claude-code",
            name,
            state: "ok",
            note: "Terminal, Claude-App und IDE · arbeitet oder wartet".into(),
        },
        sessions,
    )
}

// --- T3 Code -----------------------------------------------------------------

/// Threads with a run that has not finished. Delegated children are left out:
/// their parent is in the list and is what the user started. The run that is
/// furthest along comes first, so a thread with a running and a queued run is
/// kept as running when `t3_rows` drops the repeats.
const T3_QUERY: &str = "SELECT t.thread_id AS id, t.title AS title, p.title AS project, p.workspace_root AS root, \
     r.provider AS provider, r.status AS status, \
     CAST(strftime('%s', r.requested_at) AS INTEGER) * 1000 AS since \
     FROM orchestration_v2_projection_runs r \
     JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id \
     LEFT JOIN projection_projects p ON p.project_id = t.project_id \
     WHERE r.status IN ('queued','preparing','starting','running','waiting') \
     AND t.deleted_at IS NULL AND t.archived_at IS NULL \
     AND COALESCE(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent' \
     ORDER BY CASE r.status WHEN 'running' THEN 0 WHEN 'starting' THEN 1 WHEN 'preparing' THEN 1 \
     WHEN 'waiting' THEN 2 ELSE 3 END, r.requested_at DESC LIMIT 80";

fn provider_label(provider: &str) -> String {
    match provider {
        "claudeAgent" => "Claude".into(),
        "codex" => "Codex".into(),
        "" => "Agent".into(),
        other => other.to_string(),
    }
}

fn t3_rows(json: &str) -> Option<Vec<Session>> {
    // sqlite3 prints nothing at all for an empty result.
    if json.trim().is_empty() {
        return Some(Vec::new());
    }
    let rows: Vec<Value> = serde_json::from_str(json).ok()?;
    let mut seen = HashSet::new();
    Some(
        rows.iter()
            // One line per thread, whatever number of runs it has open.
            .filter(|row| match row.get("id").and_then(Value::as_str) {
                Some(id) => seen.insert(id.to_string()),
                None => true,
            })
            .map(|row| {
                let text = |key: &str| row.get(key).and_then(Value::as_str).unwrap_or("").trim();
                let place = Some(text("project").to_string())
                    .filter(|project| !project.is_empty())
                    .or_else(|| folder_name(text("root")));
                Session {
                    source: "t3",
                    tool: format!("T3 Code · {}", provider_label(text("provider"))),
                    title: Some(text("title").to_string())
                        .filter(|title| !title.is_empty())
                        .unwrap_or_else(|| "Thread ohne Titel".into()),
                    place,
                    status: match text("status") {
                        "waiting" | "queued" => "waiting",
                        _ => "busy",
                    },
                    since: row.get("since").and_then(Value::as_u64),
                }
            })
            .collect(),
    )
}

/// Is the T3 Code app itself open? Its database keeps a run as "running" when
/// the app quits or crashes in the middle of it, so the rows alone would show
/// work that nobody is doing.
fn t3_open(processes: &[Process]) -> bool {
    processes
        .iter()
        .any(|p| p.command.contains("/T3 Code") && p.command.contains(".app/Contents/MacOS/"))
}

fn t3_threads(home: &Path, open: bool) -> (Source, Vec<Session>) {
    let db = home.join(".t3/userdata/statev2.sqlite");
    let source = |state, note: &str| Source {
        key: "t3",
        name: "T3 Code",
        state,
        note: note.into(),
    };
    if !db.is_file() {
        return (
            source("missing", "T3 Code ist hier nicht eingerichtet."),
            Vec::new(),
        );
    }
    // Says what was seen, not what follows from it: a T3 Code that runs in
    // some other form than the app is not looked at.
    if !open {
        return (
            source("missing", "Die T3-Code-App ist nicht geöffnet."),
            Vec::new(),
        );
    }
    let rows = run(
        "/usr/bin/sqlite3",
        &[
            "-readonly",
            "-json",
            "-cmd",
            ".timeout 1500",
            &db.to_string_lossy(),
            T3_QUERY,
        ],
        Duration::from_secs(4),
    )
    .filter(|(ok, _)| *ok)
    .and_then(|(_, text)| t3_rows(&text));
    match rows {
        Some(sessions) => (
            source(
                "ok",
                "Laufende Threads aller Anbieter · arbeitet oder wartet",
            ),
            sessions,
        ),
        // The schema belongs to T3 Code and may change with any update.
        None => (
            source(
                "error",
                "Thread-Datenbank nicht lesbar. Nach einem T3-Update möglich.",
            ),
            Vec::new(),
        ),
    }
}

// --- Apps --------------------------------------------------------------------

/// Apps that keep their conversations on a server. All this machine knows is
/// that they are open.
const APPS: [(&str, &str); 3] = [
    ("/Claude.app/Contents/MacOS/Claude", "Claude-App"),
    ("/Grok Bot.app/Contents/MacOS/", "Grok Bot"),
    ("/ChatGPT.app/Contents/MacOS/ChatGPT", "ChatGPT-App"),
];

fn open_apps(processes: &[Process]) -> Vec<Session> {
    APPS.iter()
        .filter(|(needle, _)| runs(processes, needle))
        .map(|(_, label)| Session {
            source: "app",
            tool: (*label).to_string(),
            title: "Geöffnet".into(),
            place: None,
            status: "open",
            since: None,
        })
        .collect()
}

// --- Browser tabs ------------------------------------------------------------

const BROWSERS: [(&str, &str, &str, &str); 2] = [
    (
        "/Google Chrome.app/Contents/MacOS/Google Chrome",
        "Google Chrome",
        "Chrome",
        "title",
    ),
    (
        "/Safari.app/Contents/MacOS/Safari",
        "Safari",
        "Safari",
        "name",
    ),
];

/// The filter runs inside the browser's own scripting bridge, so tabs of other
/// sites do not reach this process. It is a prefix match and lets a lookalike
/// host through; `site_label` compares the exact host before anything goes on.
///
/// `is running` is asked first: telling an app that has just been closed to do
/// something would start it again.
fn tab_script(app: &str, title_property: &str) -> String {
    format!(
        "set out to \"\"\n\
         if application \"{app}\" is running then\n\
         tell application \"{app}\"\n\
         repeat with w in windows\n\
         repeat with t in tabs of w\n\
         set u to URL of t\n\
         if u starts with \"https://claude.ai\" or u starts with \"https://chatgpt.com\" \
         or u starts with \"https://chat.openai.com\" or u starts with \"https://grok.com\" then\n\
         set out to out & u & tab & ({title_property} of t) & linefeed\n\
         end if\n\
         end repeat\n\
         end repeat\n\
         end tell\n\
         end if\n\
         return out"
    )
}

fn site_label(url: &str) -> Option<&'static str> {
    let host = url.strip_prefix("https://")?.split('/').next()?;
    match host {
        "claude.ai" => Some("Claude"),
        "chatgpt.com" | "chat.openai.com" => Some("ChatGPT"),
        "grok.com" => Some("Grok"),
        _ => None,
    }
}

/// `URL<tab>title` per line. The URL carries a conversation id and stays here;
/// only the site and the tab title go on.
fn parse_tabs(browser: &str, text: &str) -> Vec<Session> {
    text.lines()
        .filter_map(|line| {
            let (url, title) = line.split_once('\t')?;
            let site = site_label(url.trim())?;
            let title = title.trim();
            Some(Session {
                source: "browser",
                tool: format!("{site} · {browser}"),
                title: if title.is_empty() {
                    "Tab ohne Titel".into()
                } else {
                    title.to_string()
                },
                place: None,
                status: "open",
                since: None,
            })
        })
        .collect()
}

fn browser_tabs(processes: &[Process], enabled: bool) -> (Source, Vec<Session>) {
    let source = |state, note: String| Source {
        key: "browser",
        name: "Browser-Tabs",
        state,
        note,
    };
    if !enabled {
        return (
            source(
                "off",
                "Ausgeschaltet. Liest nur Tabs von Claude, ChatGPT und Grok.".into(),
            ),
            Vec::new(),
        );
    }
    let mut sessions = Vec::new();
    let mut blocked = Vec::new();
    let mut asked = Vec::new();
    for (needle, app, label, property) in BROWSERS {
        // Asking a browser that is not running would start it.
        if !runs(processes, needle) {
            continue;
        }
        asked.push(label);
        match run(
            "/usr/bin/osascript",
            &["-e", &tab_script(app, property)],
            Duration::from_secs(4),
        ) {
            Some((true, text)) => sessions.extend(parse_tabs(label, &text)),
            _ => blocked.push(label),
        }
    }
    let firefox = runs(processes, "/Firefox.app/Contents/MacOS/");
    let mut note = if asked.is_empty() {
        "Chrome und Safari sind nicht geöffnet.".to_string()
    } else if blocked.is_empty() {
        format!(
            "{} · zeigt offene Tabs, nicht ob dort gerade gearbeitet wird",
            asked.join(" und ")
        )
    } else {
        format!(
            "{} antwortet nicht. Bestätige die macOS-Abfrage oder erlaube soloops unter \
             Systemeinstellungen → Datenschutz & Sicherheit → Automation.",
            blocked.join(" und ")
        )
    };
    if firefox {
        note.push_str(" Firefox gibt seine Tabs nicht frei.");
    }
    let state = if blocked.is_empty() { "ok" } else { "error" };
    (source(state, note), sessions)
}

// --- The snapshot ------------------------------------------------------------

fn rank(status: &str) -> u8 {
    match status {
        "busy" => 0,
        "waiting" => 1,
        "idle" => 2,
        _ => 3,
    }
}

pub fn scan(home: &Path, browsers: bool, now_ms: u64) -> Snapshot {
    scan_with(home, processes(), browsers, now_ms)
}

/// Without the process list nothing here can be told apart from a leftover.
/// Saying so beats an empty list that reads as "nothing is running".
fn unreadable(browsers: bool, now_ms: u64) -> Snapshot {
    let note = "Die Prozessliste von macOS war nicht lesbar.";
    let source = |key, name, state| Source {
        key,
        name,
        state,
        note: note.into(),
    };
    Snapshot {
        scanned_at: now_ms,
        sources: vec![
            source("t3", "T3 Code", "error"),
            source("claude-code", "Claude Code", "error"),
            source("app", APP_SOURCE, "error"),
            browser_tabs(&[], false).0,
        ]
        .into_iter()
        .map(|mut source| {
            if source.key == "browser" && browsers {
                source.state = "error";
                source.note = note.into();
            }
            source
        })
        .collect(),
        sessions: Vec::new(),
    }
}

const APP_SOURCE: &str = "Claude-App, ChatGPT-App, Grok Bot";

fn scan_with(
    home: &Path,
    processes: Option<Vec<Process>>,
    browsers: bool,
    now_ms: u64,
) -> Snapshot {
    let Some(processes) = processes else {
        return unreadable(browsers, now_ms);
    };
    let born: HashMap<u32, u64> = processes
        .iter()
        .map(|p| (p.pid, now_ms.saturating_sub(p.age * 1000)))
        .collect();

    let t3_open = t3_open(&processes);
    let (t3, mut sessions) = t3_threads(home, t3_open);
    // T3 Code lists its own threads, so its Claude sessions would show twice.
    // That only holds while T3 Code is open and its list could be read.
    let (claude, claude_rows) = claude_sessions(home, &born, t3_open && t3.state == "ok");
    sessions.extend(claude_rows);

    let apps = open_apps(&processes);
    let app_source = Source {
        key: "app",
        name: APP_SOURCE,
        state: "ok",
        note: "Zeigt nur, ob die App offen ist. Unterhaltungen liegen beim Anbieter.".into(),
    };
    sessions.extend(apps);

    let (browser, tabs) = browser_tabs(&processes, browsers);
    sessions.extend(tabs);

    // Working first, then by how recently something happened.
    sessions.sort_by(|a, b| {
        rank(a.status)
            .cmp(&rank(b.status))
            .then(b.since.unwrap_or(0).cmp(&a.since.unwrap_or(0)))
    });
    Snapshot {
        scanned_at: now_ms,
        sources: vec![t3, claude, app_source, browser],
        sessions,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOW: u64 = 1_798_400_000_000;

    /// Processes that started long before any session in these tests.
    fn alive(pids: &[u32]) -> HashMap<u32, u64> {
        pids.iter().map(|pid| (*pid, 1000)).collect()
    }

    fn process(pid: u32, age: u64, command: &str) -> Process {
        Process {
            pid,
            age,
            command: command.to_string(),
        }
    }

    #[test]
    fn processes_keep_paths_with_spaces() {
        let rows = parse_processes(
            "    1 3-02:00:05 /sbin/launchd\n80852    01:10 /Applications/Grok Bot.app/Contents/MacOS/Grok Bot\nx y z\n77 kaputt /bin/x\n",
        );
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0],
            process(1, 3 * 86_400 + 2 * 3600 + 5, "/sbin/launchd")
        );
        assert_eq!(rows[1].pid, 80852);
        assert_eq!(rows[1].age, 70);
        assert_eq!(
            rows[1].command,
            "/Applications/Grok Bot.app/Contents/MacOS/Grok Bot"
        );
    }

    #[test]
    fn elapsed_time_in_every_shape_ps_prints() {
        assert_eq!(parse_elapsed("00:07"), Some(7));
        assert_eq!(parse_elapsed("12:13:42"), Some(12 * 3600 + 13 * 60 + 42));
        assert_eq!(parse_elapsed("2-00:00:01"), Some(2 * 86_400 + 1));
        assert_eq!(parse_elapsed("gestern"), None);
        assert_eq!(parse_elapsed(""), None);
    }

    #[test]
    fn claude_session_reports_status_and_origin() {
        let value = json!({
            "pid": 67803,
            "cwd": "/Users/me/Projects/portfolio",
            "entrypoint": "claude-desktop",
            "name": "Landingpage erweitern",
            "status": "busy",
            "updatedAt": 5,
            "statusUpdatedAt": 9
        });
        let session = claude_session(&value, &alive(&[67803]), true).expect("session");
        assert_eq!(session.tool, "Claude Code · Claude-App");
        assert_eq!(session.title, "Landingpage erweitern");
        assert_eq!(session.place.as_deref(), Some("portfolio"));
        assert_eq!(session.status, "busy");
        assert_eq!(session.since, Some(9));
    }

    #[test]
    fn claude_session_of_a_dead_process_is_a_leftover() {
        let value = json!({ "pid": 4, "cwd": "/tmp/x", "status": "busy" });
        assert_eq!(claude_session(&value, &alive(&[5]), false), None);
    }

    #[test]
    fn a_pid_that_was_handed_to_another_process_is_a_leftover() {
        let value = json!({ "pid": 4, "cwd": "/tmp/x", "status": "busy", "startedAt": NOW });
        // The process started a second before the session wrote its file.
        let own: HashMap<u32, u64> = [(4, NOW - 1000)].into();
        assert!(claude_session(&value, &own, false).is_some());
        // `ps` rounds to seconds: a start that looks slightly later is the same process.
        let rounded: HashMap<u32, u64> = [(4, NOW + 2000)].into();
        assert!(claude_session(&value, &rounded, false).is_some());
        // Started an hour after the session: something else owns the pid now.
        let reused: HashMap<u32, u64> = [(4, NOW + 3_600_000)].into();
        assert_eq!(claude_session(&value, &reused, false), None);
    }

    #[test]
    fn claude_session_falls_back_to_the_folder_and_idle() {
        let value = json!({ "pid": 4, "cwd": "/tmp/shop", "status": "something-new" });
        let session = claude_session(&value, &alive(&[4]), false).expect("session");
        assert_eq!(session.title, "shop");
        assert_eq!(session.tool, "Claude Code · Terminal");
        assert_eq!(session.status, "idle");
        assert_eq!(session.since, None);
    }

    #[test]
    fn a_claude_session_that_asks_its_person_is_waiting() {
        let value = json!({ "pid": 4, "cwd": "/tmp/shop", "status": "waiting" });
        let session = claude_session(&value, &alive(&[4]), false).expect("session");
        assert_eq!(session.status, "waiting");
    }

    #[test]
    fn t3_started_claude_sessions_are_listed_once() {
        let value = json!({ "pid": 4, "cwd": "/tmp/shop", "entrypoint": "t3-code" });
        assert_eq!(claude_session(&value, &alive(&[4]), true), None);
        // Without a readable T3 database the session is all there is.
        let kept = claude_session(&value, &alive(&[4]), false).expect("session");
        assert_eq!(kept.tool, "Claude Code · T3 Code");
    }

    #[test]
    fn t3_rows_map_provider_status_and_project() {
        let json = r#"[
          {"id":"a","title":"Release","project":"soloops","root":"/x/soloops","provider":"claudeAgent","status":"running","since":1798406838000},
          {"id":"b","title":"","project":null,"root":"/x/webshop","provider":"codex","status":"waiting","since":null}
        ]"#;
        let rows = t3_rows(json).expect("rows");
        assert_eq!(rows[0].tool, "T3 Code · Claude");
        assert_eq!(rows[0].place.as_deref(), Some("soloops"));
        assert_eq!(rows[0].status, "busy");
        assert_eq!(rows[0].since, Some(1798406838000));
        assert_eq!(rows[1].title, "Thread ohne Titel");
        assert_eq!(rows[1].tool, "T3 Code · Codex");
        assert_eq!(rows[1].place.as_deref(), Some("webshop"));
        assert_eq!(rows[1].status, "waiting");
    }

    #[test]
    fn a_t3_thread_with_two_open_runs_is_one_line() {
        // The query puts the run that is furthest along first.
        let json = r#"[
          {"id":"a","title":"Release","provider":"codex","status":"running","since":2},
          {"id":"a","title":"Release","provider":"codex","status":"queued","since":3},
          {"id":"b","title":"Docs","provider":"codex","status":"queued","since":1}
        ]"#;
        let rows = t3_rows(json).expect("rows");
        assert_eq!(rows.len(), 2);
        assert_eq!(
            (rows[0].title.as_str(), rows[0].status),
            ("Release", "busy")
        );
        assert_eq!(
            (rows[1].title.as_str(), rows[1].status),
            ("Docs", "waiting")
        );
    }

    #[test]
    fn t3_empty_output_is_no_thread_and_garbage_is_an_error() {
        assert_eq!(t3_rows("\n"), Some(Vec::new()));
        assert_eq!(t3_rows("Error: no such table"), None);
    }

    #[test]
    fn t3_is_open_only_as_the_app_itself() {
        assert!(t3_open(&[process(
            1,
            5,
            "/Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta)"
        )]));
        assert!(t3_open(&[process(
            1,
            5,
            "/Applications/T3 Code.app/Contents/MacOS/T3 Code"
        )]));
        assert!(!t3_open(&[process(
            1,
            5,
            "/Users/me/T3 Code notes/bin/tool"
        )]));
        assert!(!t3_open(&[]));
    }

    #[test]
    fn apps_are_found_by_their_executable() {
        let processes = vec![
            process(1, 1, "/Applications/Claude.app/Contents/MacOS/Claude"),
            process(2, 1, "/Applications/Grok Bot.app/Contents/MacOS/Grok Bot"),
            // A helper of something else that merely has Claude in its name.
            process(
                3,
                1,
                "/Applications/Claude Status.app/Contents/MacOS/Claude Status",
            ),
        ];
        let apps = open_apps(&processes);
        let tools: Vec<&str> = apps.iter().map(|app| app.tool.as_str()).collect();
        assert_eq!(tools, ["Claude-App", "Grok Bot"]);
        assert!(apps.iter().all(|app| app.status == "open"));
    }

    #[test]
    fn tabs_keep_the_title_and_drop_the_url() {
        let text = "https://claude.ai/chat/abc\tAngebot prüfen - Claude\n\
                    https://chatgpt.com/c/123\t\n\
                    https://example.com/\tNicht gemeint\n\
                    kaputt\n";
        let tabs = parse_tabs("Chrome", text);
        assert_eq!(tabs.len(), 2);
        assert_eq!(tabs[0].tool, "Claude · Chrome");
        assert_eq!(tabs[0].title, "Angebot prüfen - Claude");
        assert_eq!(tabs[1].tool, "ChatGPT · Chrome");
        assert_eq!(tabs[1].title, "Tab ohne Titel");
        assert!(tabs.iter().all(|tab| !tab.title.contains("https://")));
    }

    #[test]
    fn lookalike_hosts_are_not_a_chat() {
        assert_eq!(site_label("https://claude.ai.evil.example/chat"), None);
        assert_eq!(site_label("http://claude.ai/"), None);
        assert_eq!(site_label("https://grok.com/c/1"), Some("Grok"));
        // The script's prefix match lets such a line through. It ends here.
        assert!(parse_tabs("Chrome", "https://claude.ai.evil.example/x\tGeheim\n").is_empty());
    }

    #[test]
    fn the_tab_script_only_talks_to_a_running_browser() {
        for (_, app, _, property) in BROWSERS {
            let script = tab_script(app, property);
            let guard = format!("if application \"{app}\" is running then");
            let tell = format!("tell application \"{app}\"");
            let guarded = script.find(&guard).expect("guard");
            assert!(guarded < script.find(&tell).expect("tell"));
            assert_eq!(script.matches("tell application").count(), 1);
            // Reading only: nothing that would open, focus or change a browser.
            for verb in [
                "activate",
                "launch",
                "open ",
                "make new",
                "close",
                "do JavaScript",
            ] {
                assert!(!script.contains(verb), "{verb}");
            }
        }
    }

    #[test]
    fn browsers_stay_untouched_until_enabled() {
        let processes = vec![process(
            1,
            1,
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        )];
        let (source, tabs) = browser_tabs(&processes, false);
        assert_eq!(source.state, "off");
        assert!(tabs.is_empty());
    }

    #[test]
    fn a_closed_browser_is_not_asked() {
        let (source, tabs) = browser_tabs(&[], true);
        assert_eq!(source.state, "ok");
        assert_eq!(source.note, "Chrome und Safari sind nicht geöffnet.");
        assert!(tabs.is_empty());
    }

    #[test]
    fn a_helper_that_hangs_is_cut_off() {
        let started = Instant::now();
        assert_eq!(run("/bin/sleep", &["5"], Duration::from_millis(150)), None);
        assert!(started.elapsed() < Duration::from_secs(2));
        let (ok, text) = run("/bin/echo", &["da"], Duration::from_secs(2)).expect("echo");
        assert!(ok);
        assert_eq!(text.trim(), "da");
    }

    #[test]
    fn output_that_is_not_utf8_is_still_read() {
        let (ok, text) =
            run("/usr/bin/printf", &["a\\377b\\n"], Duration::from_secs(2)).expect("printf");
        assert!(ok);
        assert!(text.starts_with('a') && text.trim_end().ends_with('b'));
    }

    /// A home folder with Claude Code sessions and no T3 Code.
    fn home_with(name: &str, sessions: &[Value]) -> std::path::PathBuf {
        let home =
            std::env::temp_dir().join(format!("soloops-agents-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let dir = home.join(".claude/sessions");
        std::fs::create_dir_all(&dir).expect("dir");
        for (i, session) in sessions.iter().enumerate() {
            std::fs::write(dir.join(format!("{i}.json")), session.to_string()).expect("file");
        }
        home
    }

    #[test]
    fn the_snapshot_puts_work_first_and_leaves_leftovers_out() {
        let home = home_with(
            "order",
            &[
                json!({ "pid": 10, "cwd": "/x/idle", "status": "idle", "startedAt": NOW - 50_000 }),
                json!({ "pid": 11, "cwd": "/x/busy", "status": "busy", "startedAt": NOW - 50_000, "statusUpdatedAt": 7 }),
                json!({ "pid": 12, "cwd": "/x/asks", "status": "waiting", "startedAt": NOW - 50_000 }),
                // Its process is gone.
                json!({ "pid": 13, "cwd": "/x/dead", "status": "busy", "startedAt": NOW - 50_000 }),
                // Its pid belongs to something that started later.
                json!({ "pid": 14, "cwd": "/x/reused", "status": "busy", "startedAt": NOW - 900_000 }),
                // Started by T3 Code, which is not open: this is all there is.
                json!({ "pid": 15, "cwd": "/x/orphan", "status": "busy", "entrypoint": "t3-code", "startedAt": NOW - 50_000, "statusUpdatedAt": 3 }),
            ],
        );
        let processes = vec![
            process(10, 60, "/bin/claude"),
            process(11, 60, "/bin/claude"),
            process(12, 60, "/bin/claude"),
            process(14, 30, "/usr/bin/vim"),
            process(15, 60, "/bin/claude"),
            process(20, 5, "/Applications/Claude.app/Contents/MacOS/Claude"),
        ];
        let snapshot = scan_with(&home, Some(processes), false, NOW);
        let _ = std::fs::remove_dir_all(&home);

        let lines: Vec<(&str, &str)> = snapshot
            .sessions
            .iter()
            .map(|s| (s.place.as_deref().unwrap_or(s.tool.as_str()), s.status))
            .collect();
        assert_eq!(
            lines,
            [
                ("busy", "busy"),
                ("orphan", "busy"),
                ("asks", "waiting"),
                ("idle", "idle"),
                ("Claude-App", "open"),
            ]
        );
        assert_eq!(snapshot.scanned_at, NOW);
        let states: Vec<(&str, &str)> = snapshot.sources.iter().map(|s| (s.key, s.state)).collect();
        assert_eq!(
            states,
            [
                ("t3", "missing"),
                ("claude-code", "ok"),
                ("app", "ok"),
                ("browser", "off")
            ]
        );
    }

    #[test]
    fn t3_threads_are_not_read_while_t3_is_closed() {
        let home = home_with("t3", &[]);
        let db = home.join(".t3/userdata");
        std::fs::create_dir_all(&db).expect("dir");
        // Not even a database: were it opened, the source would report an error.
        std::fs::write(db.join("statev2.sqlite"), "kein sqlite").expect("file");
        let closed = scan_with(&home, Some(Vec::new()), false, NOW);
        let open = scan_with(
            &home,
            Some(vec![process(
                1,
                5,
                "/Applications/T3 Code (Beta).app/Contents/MacOS/T3 Code (Beta)",
            )]),
            false,
            NOW,
        );
        let _ = std::fs::remove_dir_all(&home);
        assert_eq!(closed.sources[0].state, "missing");
        assert_eq!(
            closed.sources[0].note,
            "Die T3-Code-App ist nicht geöffnet."
        );
        assert_eq!(open.sources[0].state, "error");
    }

    /// The query itself, against a database shaped like the one T3 Code keeps.
    #[test]
    fn the_t3_query_lists_each_working_thread_once() {
        let home = home_with("t3-query", &[]);
        let dir = home.join(".t3/userdata");
        std::fs::create_dir_all(&dir).expect("dir");
        let db = dir.join("statev2.sqlite");
        let setup = r#"
          CREATE TABLE projection_projects (project_id TEXT, title TEXT, workspace_root TEXT);
          CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, project_id TEXT,
            title TEXT, deleted_at TEXT, archived_at TEXT, payload_json TEXT);
          CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT,
            provider TEXT, status TEXT, requested_at TEXT);
          INSERT INTO projection_projects VALUES ('p1', 'soloops', '/x/soloops');
          INSERT INTO orchestration_v2_projection_threads VALUES
            ('a', 'p1', 'Release', NULL, NULL, '{}'),
            ('b', NULL, 'Docs', NULL, NULL, '{}'),
            ('done', 'p1', 'Fertig', NULL, NULL, '{}'),
            ('child', 'p1', 'Teilaufgabe', NULL, NULL, '{"lineage":{"relationshipToParent":"subagent"}}'),
            ('gone', 'p1', 'Entfernt', '2026-12-27T10:00:00.000Z', NULL, '{}'),
            ('old', 'p1', 'Archiviert', NULL, '2026-12-27T10:00:00.000Z', '{}');
          INSERT INTO orchestration_v2_projection_runs VALUES
            ('r1', 'a', 'claudeAgent', 'running', '2026-12-27T20:00:00.000Z'),
            ('r2', 'a', 'claudeAgent', 'queued', '2026-12-27T21:00:00.000Z'),
            ('r3', 'b', 'codex', 'waiting', '2026-12-27T19:00:00.000Z'),
            ('r4', 'done', 'codex', 'completed', '2026-12-27T22:00:00.000Z'),
            ('r5', 'child', 'codex', 'running', '2026-12-27T22:00:00.000Z'),
            ('r6', 'gone', 'codex', 'running', '2026-12-27T22:00:00.000Z'),
            ('r7', 'old', 'codex', 'running', '2026-12-27T22:00:00.000Z');"#;
        let made = run(
            "/usr/bin/sqlite3",
            &[&db.to_string_lossy(), setup],
            Duration::from_secs(5),
        );
        assert_eq!(made.map(|(ok, _)| ok), Some(true));

        let (source, rows) = t3_threads(&home, true);
        let _ = std::fs::remove_dir_all(&home);
        assert_eq!(source.state, "ok");
        let lines: Vec<(&str, &str, &str, Option<&str>)> = rows
            .iter()
            .map(|s| {
                (
                    s.title.as_str(),
                    s.status,
                    s.tool.as_str(),
                    s.place.as_deref(),
                )
            })
            .collect();
        assert_eq!(
            lines,
            [
                // Running and queued at once: one line, and it says running.
                ("Release", "busy", "T3 Code · Claude", Some("soloops")),
                ("Docs", "waiting", "T3 Code · Codex", None),
            ]
        );
        // 2026-12-27T20:00:00Z
        assert_eq!(rows[0].since, Some(1_798_401_600_000));
    }

    #[test]
    fn without_the_process_list_nothing_is_claimed() {
        let home = home_with(
            "ps",
            &[json!({ "pid": 10, "cwd": "/x/a", "status": "busy" })],
        );
        let snapshot = scan_with(&home, None, true, NOW);
        let _ = std::fs::remove_dir_all(&home);
        assert!(snapshot.sessions.is_empty());
        assert!(snapshot.sources.iter().all(|s| s.state == "error"));
        assert!(snapshot
            .sources
            .iter()
            .all(|s| s.note.contains("Prozessliste")));
        // With browser tabs switched off that source stays "off".
        let off = scan_with(Path::new("/nonexistent"), None, false, NOW);
        assert_eq!(off.sources[3].state, "off");
    }

    /// Manual smoke test against this machine, browsers left alone:
    /// `cargo test scan_this_machine -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn scan_this_machine() {
        let home = std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default());
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let snapshot = scan(&home, false, now);
        println!("{}", serde_json::to_string_pretty(&snapshot).expect("json"));
        assert_eq!(snapshot.sources.len(), 4);
    }
}
