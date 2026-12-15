import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendFlightLog,
  applyLocalAction,
  createSnapshot,
  evaluateAction,
  getFlightLog,
  listSnapshots,
  listWorkspaceFiles,
  rewindToSnapshot,
} from './seatbelt.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORKSPACE = path.resolve(__dirname, '../demo-workspace');
const PORT = Number(process.env.SEATBELT_PORT || 4190);

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data, null, 2));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, workspace: DEFAULT_WORKSPACE });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      sendJson(res, 200, {
        workspace: DEFAULT_WORKSPACE,
        files: listWorkspaceFiles(DEFAULT_WORKSPACE),
        snapshots: listSnapshots(DEFAULT_WORKSPACE),
        logs: getFlightLog(DEFAULT_WORKSPACE),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/snapshot') {
      const body = await readBody(req);
      const manifest = createSnapshot(DEFAULT_WORKSPACE, body.label || 'Manual Checkpoint');
      sendJson(res, 200, { manifest, snapshots: listSnapshots(DEFAULT_WORKSPACE) });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/evaluate') {
      const body = await readBody(req);
      const result = evaluateAction(body.action || {}, body.policy || {});
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/execute') {
      const body = await readBody(req);
      const action = body.action || {};
      const policy = body.policy || {};
      const check = evaluateAction(action, policy);

      if (check.tier === 'PRE_FLIGHT_LOCK' && !body.human_approved) {
        appendFlightLog(DEFAULT_WORKSPACE, {
          type: 'PRE_FLIGHT_PAUSED',
          tier: 'PRE_FLIGHT_LOCK',
          summary: check.plain_english_summary,
        });
        sendJson(res, 200, { paused: true, evaluation: check });
        return;
      }

      if (check.tier === 'REWINDABLE' && body.auto_snapshot !== false) {
        createSnapshot(DEFAULT_WORKSPACE, `Auto-checkpoint before ${action.target || action.kind}`);
      }

      const outcome = applyLocalAction(DEFAULT_WORKSPACE, action);
      sendJson(res, 200, {
        paused: false,
        evaluation: check,
        outcome,
        files: listWorkspaceFiles(DEFAULT_WORKSPACE),
        snapshots: listSnapshots(DEFAULT_WORKSPACE),
        logs: getFlightLog(DEFAULT_WORKSPACE),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/block') {
      const body = await readBody(req);
      appendFlightLog(DEFAULT_WORKSPACE, {
        type: 'BLOCKED_BY_HUMAN',
        tier: 'PRE_FLIGHT_LOCK',
        summary: `Blocked: ${body.summary || 'Dangerous agent action stopped'}`,
      });
      sendJson(res, 200, { logs: getFlightLog(DEFAULT_WORKSPACE) });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/rewind') {
      const body = await readBody(req);
      const result = rewindToSnapshot(DEFAULT_WORKSPACE, body.snapshotId);
      sendJson(res, 200, {
        ...result,
        snapshots: listSnapshots(DEFAULT_WORKSPACE),
        logs: getFlightLog(DEFAULT_WORKSPACE),
      });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 400, { error: err.message });
  }
});

if (!fs.existsSync(DEFAULT_WORKSPACE)) {
  fs.mkdirSync(DEFAULT_WORKSPACE, { recursive: true });
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`AI Seatbelt Local Engine running on http://127.0.0.1:${PORT}`);
  console.log(`Guarding workspace: ${DEFAULT_WORKSPACE}`);
});
