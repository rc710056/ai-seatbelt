#!/usr/bin/env node
import path from 'node:path';
import {
  createSnapshot,
  evaluateAction,
  listSnapshots,
  rewindToSnapshot,
} from './seatbelt.mjs';

const [, , cmd, ...args] = process.argv;
const workspace = path.resolve(process.cwd(), args[0] || './demo-workspace');

if (cmd === 'snapshot') {
  const snap = createSnapshot(workspace, args[1] || 'CLI Checkpoint');
  console.log(`Snapshot created: ${snap.id} (${snap.file_count} files)`);
} else if (cmd === 'list') {
  const snaps = listSnapshots(workspace);
  console.table(snaps.map((s) => ({ id: s.id, label: s.label, files: s.file_count, at: s.created_at })));
} else if (cmd === 'rewind') {
  const snapId = args[1];
  if (!snapId) {
    console.error('Usage: node engine/cli.mjs rewind <workspace> <snapshotId>');
    process.exit(1);
  }
  const out = rewindToSnapshot(workspace, snapId);
  console.log(`Rewound to ${out.restored_snapshot.id} (${out.current_files.length} files restored)`);
} else if (cmd === 'check') {
  const kind = args[0] || 'send_email';
  const target = args[1] || '14-clients@external.com';
  const result = evaluateAction({ kind, target, recipient_count: 14 });
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log('AI Seatbelt CLI Commands:');
  console.log('  node engine/cli.mjs snapshot <folder> [label]');
  console.log('  node engine/cli.mjs list <folder>');
  console.log('  node engine/cli.mjs rewind <folder> <snapshotId>');
  console.log('  node engine/cli.mjs check <actionKind> <target>');
}
