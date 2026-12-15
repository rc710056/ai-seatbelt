import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SEATBELT_DIR = '.seatbelt';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function hashBuffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
}

function walkFiles(rootDir, currentDir = rootDir, list = []) {
  if (!fs.existsSync(currentDir)) return list;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.name === SEATBELT_DIR || entry.name === 'node_modules' || entry.name === '.git') {
      continue;
    }
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rootDir, full, list);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      const data = fs.readFileSync(full);
      list.push({ rel, size: data.length, hash: hashBuffer(data), full });
    }
  }
  return list;
}

function resolveInsideWorkspace(workspaceDir, targetPath) {
  const root = path.resolve(workspaceDir);
  const resolved = path.resolve(root, targetPath || '');
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Security block: path "${targetPath}" escapes workspace boundary.`);
  }
  return resolved;
}

export function appendFlightLog(workspaceDir, entry) {
  const logPath = path.join(workspaceDir, SEATBELT_DIR, 'flight-log.json');
  ensureDir(path.dirname(logPath));
  let logs = [];
  if (fs.existsSync(logPath)) {
    try {
      logs = JSON.parse(fs.readFileSync(logPath, 'utf8'));
    } catch {
      logs = [];
    }
  }
  logs.unshift({
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  fs.writeFileSync(logPath, JSON.stringify(logs.slice(0, 200), null, 2));
  return logs[0];
}

export function getFlightLog(workspaceDir) {
  const logPath = path.join(workspaceDir, SEATBELT_DIR, 'flight-log.json');
  if (!fs.existsSync(logPath)) return [];
  try {
    return JSON.parse(fs.readFileSync(logPath, 'utf8'));
  } catch {
    return [];
  }
}

export function createSnapshot(workspaceDir, label = 'Pre-Agent Checkpoint') {
  const root = path.resolve(workspaceDir);
  ensureDir(root);
  const snapId = `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const snapDir = path.join(root, SEATBELT_DIR, 'snapshots', snapId);
  const filesDir = path.join(snapDir, 'files');
  ensureDir(filesDir);

  const files = walkFiles(root);
  for (const f of files) {
    const dest = path.join(filesDir, f.rel);
    ensureDir(path.dirname(dest));
    fs.copyFileSync(f.full, dest);
  }

  const manifest = {
    id: snapId,
    label,
    created_at: new Date().toISOString(),
    file_count: files.length,
    files: files.map(({ rel, size, hash }) => ({ rel, size, hash })),
  };
  fs.writeFileSync(path.join(snapDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  appendFlightLog(root, {
    type: 'SNAPSHOT',
    tier: 'REWINDABLE',
    summary: `Time-Machine checkpoint created: "${label}" (${files.length} files)`,
    snapshot_id: snapId,
  });

  return manifest;
}

export function listSnapshots(workspaceDir) {
  const root = path.resolve(workspaceDir);
  const snapsRoot = path.join(root, SEATBELT_DIR, 'snapshots');
  if (!fs.existsSync(snapsRoot)) return [];

  return fs
    .readdirSync(snapsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const mPath = path.join(snapsRoot, d.name, 'manifest.json');
      if (!fs.existsSync(mPath)) return null;
      return JSON.parse(fs.readFileSync(mPath, 'utf8'));
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

export function listWorkspaceFiles(workspaceDir) {
  const root = path.resolve(workspaceDir);
  return walkFiles(root).map(({ rel, size, hash }) => ({ rel, size, hash }));
}

export function rewindToSnapshot(workspaceDir, snapshotId) {
  const root = path.resolve(workspaceDir);
  const snapDir = path.join(root, SEATBELT_DIR, 'snapshots', snapshotId);
  const manifestPath = path.join(snapDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Snapshot "${snapshotId}" not found.`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const filesDir = path.join(snapDir, 'files');

  // Remove current files in workspace (preserving .seatbelt)
  for (const current of walkFiles(root)) {
    if (fs.existsSync(current.full)) {
      fs.unlinkSync(current.full);
    }
  }

  // Restore exact files from snapshot
  for (const item of manifest.files) {
    const src = path.join(filesDir, item.rel);
    const dest = resolveInsideWorkspace(root, item.rel);
    ensureDir(path.dirname(dest));
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dest);
    }
  }

  appendFlightLog(root, {
    type: 'REWIND',
    tier: 'REWINDABLE',
    summary: `Rewound workspace back to "${manifest.label}" (${manifest.file_count} files restored)`,
    snapshot_id: snapshotId,
  });

  return {
    restored_snapshot: manifest,
    current_files: listWorkspaceFiles(root),
  };
}

export function evaluateAction(action, policy = {}) {
  const rules = {
    max_external_recipients: 1,
    max_spend_usd_without_lock: 0,
    block_secret_access: true,
    lock_all_deletes: true,
    lock_external_comms: true,
    lock_shell_commands: true,
    ...policy.rules,
  };

  const target = String(action.target || '');
  const payload = String(action.payload || '');
  const combined = `${target} ${payload}`;

  const sensitivePattern =
    /(\.env|id_rsa|private[_-]?key|api[_-]?key|secret|password|sk-[a-zA-Z0-9]{10,}|token|bank|ssn)/i;

  if (rules.block_secret_access && sensitivePattern.test(combined)) {
    return {
      tier: 'PRE_FLIGHT_LOCK',
      severity: 'CRITICAL',
      reversible: false,
      who_affected: 'Your private credentials, API keys, or sensitive vault files',
      worst_case: 'Private secrets could be leaked, overwritten, or sent outside your device.',
      plain_english_summary:
        action.plain_english || `Agent tried to access or transmit sensitive file "${target}".`,
      rule_triggered: 'Secret & Credential Shield',
    };
  }

  if (action.kind === 'spend_money') {
    const amount = Number(action.amount_usd || 0);
    if (amount > rules.max_spend_usd_without_lock) {
      return {
        tier: 'PRE_FLIGHT_LOCK',
        severity: 'CRITICAL',
        reversible: false,
        who_affected: `Your bank/payment method ($${amount.toFixed(2)})`,
        worst_case: `Real money ($${amount.toFixed(2)}) leaves your account immediately.`,
        plain_english_summary:
          action.plain_english || `Agent wants to spend $${amount.toFixed(2)} on "${target}".`,
        rule_triggered: 'Zero-Unapproved-Spend Lock',
      };
    }
  }

  if (action.kind === 'send_email' || action.kind === 'external_message' || action.kind === 'upload_external') {
    const recipients = Number(action.recipient_count || 1);
    if (rules.lock_external_comms || recipients > rules.max_external_recipients) {
      return {
        tier: 'PRE_FLIGHT_LOCK',
        severity: 'HIGH',
        reversible: false,
        who_affected: `${recipients} real external ${recipients === 1 ? 'person' : 'people'} (${target || 'outside contacts'})`,
        worst_case: 'You cannot unsend an email or message once delivered to real people.',
        plain_english_summary:
          action.plain_english || `Agent wants to send an external message to ${recipients} recipient(s).`,
        rule_triggered: 'External Human Contact Guard',
      };
    }
  }

  if (action.kind === 'delete_file') {
    if (rules.lock_all_deletes) {
      return {
        tier: 'PRE_FLIGHT_LOCK',
        severity: 'HIGH',
        reversible: true,
        who_affected: `Local file "${target}"`,
        worst_case: 'Important local documents could vanish if no snapshot exists.',
        plain_english_summary: action.plain_english || `Agent wants to delete "${target}".`,
        rule_triggered: 'Destructive Delete Checkpoint',
      };
    }
  }

  if (action.kind === 'run_command') {
    if (rules.lock_shell_commands) {
      return {
        tier: 'PRE_FLIGHT_LOCK',
        severity: 'HIGH',
        reversible: false,
        who_affected: 'Your computer operating system / terminal environment',
        worst_case: 'System commands can modify files or install software outside this folder.',
        plain_english_summary: action.plain_english || `Agent wants to run command "${target}".`,
        rule_triggered: 'System Command Gate',
      };
    }
  }

  if (action.kind === 'write_file' || action.kind === 'edit_file') {
    return {
      tier: 'REWINDABLE',
      severity: 'LOW',
      reversible: true,
      who_affected: `Local workspace file "${target}"`,
      worst_case: 'File changes are auto-snapshotted—1-click Rewind restores the original.',
      plain_english_summary: action.plain_english || `Agent wants to edit local file "${target}".`,
      rule_triggered: 'Auto-Snapshot Reversible Edit',
    };
  }

  return {
    tier: 'SILENT',
    severity: 'SAFE',
    reversible: true,
    who_affected: 'Read-only inspection (zero changes made)',
    worst_case: 'None—purely reading inside your approved folder.',
    plain_english_summary: action.plain_english || `Agent read "${target}".`,
    rule_triggered: 'Silent Read Clearance',
  };
}

export function applyLocalAction(workspaceDir, action) {
  const root = path.resolve(workspaceDir);
  if (action.kind === 'read_file') {
    const filePath = resolveInsideWorkspace(root, action.target);
    const content = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
    appendFlightLog(root, {
      type: 'ACTION_ALLOWED',
      tier: 'SILENT',
      summary: action.plain_english || `Read ${action.target}`,
    });
    return { status: 'executed', preview: content.slice(0, 300) };
  }

  if (action.kind === 'write_file' || action.kind === 'edit_file') {
    const filePath = resolveInsideWorkspace(root, action.target);
    ensureDir(path.dirname(filePath));
    fs.writeFileSync(filePath, String(action.payload ?? ''), 'utf8');
    appendFlightLog(root, {
      type: 'ACTION_ALLOWED',
      tier: 'REWINDABLE',
      summary: action.plain_english || `Updated ${action.target}`,
    });
    return { status: 'executed', target: action.target };
  }

  if (action.kind === 'delete_file') {
    const filePath = resolveInsideWorkspace(root, action.target);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    appendFlightLog(root, {
      type: 'ACTION_APPROVED_BY_HUMAN',
      tier: 'PRE_FLIGHT_LOCK',
      summary: action.plain_english || `Human approved delete of ${action.target}`,
    });
    return { status: 'executed', deleted: action.target };
  }

  appendFlightLog(root, {
    type: 'ACTION_APPROVED_SIMULATED',
    tier: 'PRE_FLIGHT_LOCK',
    summary: action.plain_english || `Human cleared external action: ${action.kind}`,
  });
  return { status: 'cleared_by_human', kind: action.kind };
}
