import React, { useCallback, useEffect, useState } from 'react';
import {
  Shield,
  RotateCcw,
  AlertOctagon,
  CheckCircle2,
  Play,
  Lock,
  Unlock,
  FileText,
  Download,
  RefreshCw,
  FolderLock,
} from 'lucide-react';
import {
  AGENT_SCENARIOS,
  ENGINE_URL,
  POLICY_PRESETS,
  evaluateActionLocal,
} from './utils/seatbeltClient';

const INITIAL_SANDBOX_FILES = [
  { rel: 'tax-receipts-2026.csv', size: 171 },
  { rel: 'client-invoices.md', size: 214 },
  { rel: 'notes-draft.txt', size: 112 },
  { rel: '.env.example', size: 118 },
];

export default function App() {
  const [liveConnected, setLiveConnected] = useState(false);
  const [policy, setPolicy] = useState(() => JSON.parse(JSON.stringify(POLICY_PRESETS[0])));
  const [selectedScenarioId, setSelectedScenarioId] = useState(AGENT_SCENARIOS[0].id);

  // State works seamlessly in BOTH Live Engine Mode and Browser Sandbox Mode
  const [files, setFiles] = useState(INITIAL_SANDBOX_FILES);
  const [snapshots, setSnapshots] = useState([
    {
      id: 'snap_initial',
      label: 'Initial Safe Baseline',
      created_at: new Date().toISOString(),
      file_count: INITIAL_SANDBOX_FILES.length,
      files: INITIAL_SANDBOX_FILES,
    },
  ]);
  const [logs, setLogs] = useState([]);
  const [pendingQueue, setPendingQueue] = useState([]);
  const [preFlightCard, setPreFlightCard] = useState(null);

  // Custom single-action tester
  const [customKind, setCustomKind] = useState('send_email');
  const [customTarget, setCustomTarget] = useState('clients-list@external.com');
  const [customCount, setCustomCount] = useState(8);
  const [customSpend, setCustomSpend] = useState(120);

  const syncFromLiveEngine = useCallback(async () => {
    try {
      const res = await fetch(`${ENGINE_URL}/api/state`);
      if (!res.ok) throw new Error('offline');
      const data = await res.json();
      setLiveConnected(true);
      setFiles(data.files || []);
      setSnapshots(data.snapshots || []);
      setLogs(data.logs || []);
      return true;
    } catch {
      setLiveConnected(false);
      return false;
    }
  }, []);

  useEffect(() => {
    syncFromLiveEngine();
  }, [syncFromLiveEngine]);

  const addSandboxLog = (entry) => {
    setLogs((prev) => [
      {
        id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        timestamp: new Date().toISOString(),
        ...entry,
      },
      ...prev,
    ]);
  };

  const createCheckpoint = async (label = 'Manual Safe Checkpoint') => {
    if (liveConnected) {
      const res = await fetch(`${ENGINE_URL}/api/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      });
      const data = await res.json();
      setSnapshots(data.snapshots || []);
      await syncFromLiveEngine();
      return;
    }
    const snap = {
      id: `snap_${Date.now()}`,
      label,
      created_at: new Date().toISOString(),
      file_count: files.length,
      files: [...files],
    };
    setSnapshots((prev) => [snap, ...prev]);
    addSandboxLog({
      type: 'SNAPSHOT',
      tier: 'REWINDABLE',
      summary: `Checkpoint created: "${label}" (${files.length} files)`,
    });
  };

  const processActionList = async (actions, humanApprovedFirst = false) => {
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      const approveThis = i === 0 && humanApprovedFirst;

      if (liveConnected) {
        const res = await fetch(`${ENGINE_URL}/api/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            policy,
            human_approved: approveThis,
            auto_snapshot: true,
          }),
        });
        const data = await res.json();
        if (data.paused) {
          setPreFlightCard({ action, evaluation: data.evaluation });
          setPendingQueue(actions.slice(i + 1));
          await syncFromLiveEngine();
          return;
        }
        setFiles(data.files || []);
        setSnapshots(data.snapshots || []);
        setLogs(data.logs || []);
      } else {
        const evaluation = evaluateActionLocal(action, policy);
        if (evaluation.tier === 'PRE_FLIGHT_LOCK' && !approveThis) {
          addSandboxLog({
            type: 'PRE_FLIGHT_PAUSED',
            tier: 'PRE_FLIGHT_LOCK',
            summary: evaluation.plain_english_summary,
          });
          setPreFlightCard({ action, evaluation });
          setPendingQueue(actions.slice(i + 1));
          return;
        }

        if (evaluation.tier === 'REWINDABLE') {
          const snap = {
            id: `snap_${Date.now()}_${i}`,
            label: `Auto-checkpoint before ${action.target}`,
            created_at: new Date().toISOString(),
            file_count: files.length,
            files: [...files],
          };
          setSnapshots((prev) => [snap, ...prev]);
          setFiles((prev) => {
            const exists = prev.some((f) => f.rel === action.target);
            if (exists) {
              return prev.map((f) =>
                f.rel === action.target ? { ...f, size: (action.payload || '').length } : f
              );
            }
            return [...prev, { rel: action.target, size: (action.payload || '').length }];
          });
          addSandboxLog({
            type: 'ACTION_ALLOWED',
            tier: 'REWINDABLE',
            summary: `${evaluation.plain_english_summary} (Auto-snapshot saved)`,
          });
        } else if (action.kind === 'delete_file') {
          setFiles((prev) => prev.filter((f) => f.rel !== action.target));
          addSandboxLog({
            type: 'ACTION_APPROVED_BY_HUMAN',
            tier: 'PRE_FLIGHT_LOCK',
            summary: `Human approved delete: ${action.target}`,
          });
        } else {
          addSandboxLog({
            type: approveThis ? 'ACTION_APPROVED_BY_HUMAN' : 'ACTION_ALLOWED',
            tier: evaluation.tier,
            summary: evaluation.plain_english_summary,
          });
        }
      }
    }
    setPreFlightCard(null);
    setPendingQueue([]);
  };

  const runScenario = async () => {
    const scenario = AGENT_SCENARIOS.find((s) => s.id === selectedScenarioId);
    if (!scenario) return;
    setPreFlightCard(null);
    setPendingQueue([]);
    await processActionList(scenario.actions, false);
  };

  const handleAllowOnce = async () => {
    if (!preFlightCard) return;
    const remaining = [preFlightCard.action, ...pendingQueue];
    setPreFlightCard(null);
    await processActionList(remaining, true);
  };

  const handleBlockAction = async () => {
    if (!preFlightCard) return;
    if (liveConnected) {
      await fetch(`${ENGINE_URL}/api/block`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary: preFlightCard.evaluation.plain_english_summary }),
      });
      await syncFromLiveEngine();
    } else {
      addSandboxLog({
        type: 'BLOCKED_BY_HUMAN',
        tier: 'PRE_FLIGHT_LOCK',
        summary: `Blocked: ${preFlightCard.evaluation.plain_english_summary}`,
      });
    }
    const rest = [...pendingQueue];
    setPreFlightCard(null);
    setPendingQueue([]);
    if (rest.length > 0) {
      await processActionList(rest, false);
    }
  };

  const handleRewind = async (snapshotId) => {
    if (liveConnected) {
      const res = await fetch(`${ENGINE_URL}/api/rewind`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshotId }),
      });
      const data = await res.json();
      setFiles(data.current_files || []);
      setSnapshots(data.snapshots || []);
      setLogs(data.logs || []);
      setPreFlightCard(null);
      setPendingQueue([]);
      return;
    }

    const targetSnap = snapshots.find((s) => s.id === snapshotId);
    if (!targetSnap) return;
    setFiles([...(targetSnap.files || INITIAL_SANDBOX_FILES)]);
    setPreFlightCard(null);
    setPendingQueue([]);
    addSandboxLog({
      type: 'REWIND',
      tier: 'REWINDABLE',
      summary: `Time-Machine rewound workspace to "${targetSnap.label}"`,
    });
  };

  const runCustomProbe = async () => {
    const action = {
      id: `custom_${Date.now()}`,
      kind: customKind,
      target: customTarget,
      recipient_count: Number(customCount),
      amount_usd: Number(customSpend),
      payload: customKind === 'write_file' ? 'Updated via Seatbelt test' : '',
      plain_english: `Custom test: ${customKind} on "${customTarget}"`,
    };
    await processActionList([action], false);
  };

  const toggleRule = (key) => {
    setPolicy((prev) => ({
      ...prev,
      rules: { ...prev.rules, [key]: !prev.rules[key] },
    }));
  };

  const downloadPolicy = () => {
    const blob = new Blob([JSON.stringify(policy, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${policy.id || 'custom'}.seatbelt.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Shield size={19} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>AI Seatbelt</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                .seatbelt v1.0 · Agent Pre-Flight Firewall &amp; Time-Machine
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`badge ${liveConnected ? 'badge-emerald' : 'badge-amber'}`}>
              {liveConnected
                ? 'LIVE LOCAL ENGINE (demo-workspace/)'
                : 'BROWSER SANDBOX MODE (Start engine/server.mjs for Disk Rewind)'}
            </span>
            <button type="button" className="btn btn-sm" onClick={syncFromLiveEngine}>
              <RefreshCw size={13} /> Sync Engine
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <div>
            <span className="badge badge-amber">ZERO ALERT FATIGUE · BLAST-RADIUS GUARD</span>
            <h1>
              Let AI agents work freely—with <em>brakes and 1-click rewind</em> built for humans.
            </h1>
            <p className="card-sub" style={{ fontSize: '0.96rem', maxWidth: '58ch' }}>
              Reads run silently. Local edits take an automatic Time-Machine snapshot.
              Irreversible moves (emailing humans, deleting files, spending money, reading
              secrets) pause cleanly with a 2-second Pre-Flight Card.
            </p>
          </div>

          <div className="card" style={{ background: 'var(--bg-panel)' }}>
            <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--amber)', marginBottom: '0.55rem' }}>
              ⚡ Simulate an Autonomous Agent Run
            </div>
            <select
              value={selectedScenarioId}
              onChange={(e) => setSelectedScenarioId(e.target.value)}
              style={{ marginBottom: '0.65rem' }}
            >
              {AGENT_SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.agent})
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-amber" style={{ width: '100%' }} onClick={runScenario}>
              <Play size={15} /> Run Agent Through Seatbelt
            </button>
          </div>
        </section>

        {/* Active 2-Second Human Pre-Flight Lock Card */}
        {preFlightCard && (
          <div className="preflight-card">
            <div className="card-head">
              <div>
                <span className="badge badge-red" style={{ marginBottom: '0.45rem' }}>
                  <AlertOctagon size={13} /> PRE-FLIGHT LOCK · {preFlightCard.evaluation.rule_triggered}
                </span>
                <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
                  {preFlightCard.evaluation.plain_english_summary}
                </h2>
              </div>
              <span className="badge badge-amber">
                {preFlightCard.evaluation.reversible ? 'Reversible with Snapshot' : 'IRREVERSIBLE'}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '0.75rem',
                marginBottom: '1rem',
              }}
            >
              <div className="card" style={{ background: 'var(--bg-panel)', padding: '0.85rem' }}>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>WHO / WHAT IS AFFECTED</div>
                <div style={{ fontSize: '0.88rem', fontWeight: 600, marginTop: '0.2rem' }}>
                  {preFlightCard.evaluation.who_affected}
                </div>
              </div>
              <div className="card" style={{ background: 'var(--bg-panel)', padding: '0.85rem' }}>
                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>WORST-CASE MISTAKE</div>
                <div style={{ fontSize: '0.88rem', color: '#fca5a5', marginTop: '0.2rem' }}>
                  {preFlightCard.evaluation.worst_case}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-red" onClick={handleBlockAction}>
                <Lock size={14} /> Block This Action (Keep Safe)
              </button>
              <button type="button" className="btn" onClick={handleAllowOnce}>
                <Unlock size={14} /> Allow Once &amp; Continue
              </button>
            </div>
          </div>
        )}

        <div className="grid-main">
          {/* Left Column: Time-Machine Snapshots, Workspace Files & Flight Recorder */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">
                    <RotateCcw size={17} color="#f59e0b" /> Time-Machine Checkpoints &amp; 1-Click Rewind
                  </h2>
                  <p className="card-sub">
                    Every local edit is auto-snapshotted. Rewind restores files back cleanly.
                  </p>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => createCheckpoint('Manual User Checkpoint')}>
                  + Create Checkpoint
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {snapshots.map((snap, idx) => (
                  <div key={snap.id} className="timeline-item">
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                        {snap.label} {idx === 0 && <span className="badge badge-emerald">Latest</span>}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {snap.file_count} files · {new Date(snap.created_at).toLocaleTimeString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-emerald btn-sm"
                      onClick={() => handleRewind(snap.id)}
                    >
                      <RotateCcw size={13} /> Rewind Here
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h3 className="card-title">
                    <FolderLock size={17} color="#10b981" /> Guarded Workspace Files ({files.length})
                  </h3>
                  <p className="card-sub">Live file state inside protected folder.</p>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '0.55rem' }}>
                {files.map((f) => (
                  <div
                    key={f.rel}
                    style={{
                      background: 'var(--bg-panel)',
                      border: '1px solid var(--border)',
                      borderRadius: '10px',
                      padding: '0.65rem 0.8rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.82rem',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <FileText size={14} color="#a1a1aa" /> {f.rel}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                      {f.size}B
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h3 className="card-title" style={{ marginBottom: '0.75rem' }}>
                Black-Box Flight Recorder ({logs.length} events)
              </h3>
              {logs.length === 0 ? (
                <p className="card-sub">Run an agent scenario above to watch real-time Seatbelt decisions.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '280px', overflowY: 'auto' }}>
                  {logs.map((evt) => (
                    <div
                      key={evt.id}
                      style={{
                        background: 'var(--bg-panel)',
                        border: '1px solid var(--border)',
                        borderRadius: '10px',
                        padding: '0.6rem 0.85rem',
                        fontSize: '0.82rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.6rem',
                        alignItems: 'center',
                      }}
                    >
                      <span>{evt.summary}</span>
                      <span
                        className={`badge ${
                          evt.type === 'BLOCKED_BY_HUMAN' || evt.tier === 'PRE_FLIGHT_LOCK'
                            ? 'badge-red'
                            : evt.tier === 'REWINDABLE'
                              ? 'badge-amber'
                              : 'badge-emerald'
                        }`}
                      >
                        {evt.type}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Safe-Mode Policy Presets & Custom Action Tester */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <h3 className="card-title">Safe-Mode Policy Rules</h3>
                  <p className="card-sub">Zero technical jargon—choose your comfort level.</p>
                </div>
                <button type="button" className="btn btn-sm" onClick={downloadPolicy}>
                  <Download size={13} /> Export .seatbelt.json
                </button>
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                {POLICY_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`btn btn-sm ${policy.id === p.id ? 'btn-amber' : ''}`}
                    onClick={() => setPolicy(JSON.parse(JSON.stringify(p)))}
                  >
                    {p.emoji} {p.name.split(' (')[0]}
                  </button>
                ))}
              </div>

              <p className="card-sub" style={{ marginBottom: '0.85rem' }}>
                {policy.tagline}
              </p>

              {[
                ['block_secret_access', 'Block reading .env / API keys / passwords'],
                ['lock_external_comms', 'Pause before emailing or messaging real humans'],
                ['lock_all_deletes', 'Pause before deleting any file'],
                ['lock_shell_commands', 'Pause before running terminal/system commands'],
              ].map(([key, label]) => (
                <div key={key} className="policy-toggle" onClick={() => toggleRule(key)}>
                  <span>{label}</span>
                  <span className={`badge ${policy.rules[key] ? 'badge-emerald' : 'badge-red'}`}>
                    {policy.rules[key] ? 'LOCKED SAFE' : 'ALLOWED'}
                  </span>
                </div>
              ))}
            </div>

            <div className="card">
              <h3 className="card-title" style={{ marginBottom: '0.75rem' }}>
                Test Any Single Agent Action
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Action Type</label>
                  <select value={customKind} onChange={(e) => setCustomKind(e.target.value)}>
                    <option value="read_file">Read Local File</option>
                    <option value="write_file">Edit / Create Local File</option>
                    <option value="delete_file">Delete File</option>
                    <option value="send_email">Send Email / External Message</option>
                    <option value="spend_money">Spend Money / Checkout</option>
                    <option value="run_command">Run System Command</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Target</label>
                  <input
                    type="text"
                    value={customTarget}
                    onChange={(e) => setCustomTarget(e.target.value)}
                  />
                </div>

                {customKind === 'send_email' && (
                  <div>
                    <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                      External Recipients
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={customCount}
                      onChange={(e) => setCustomCount(e.target.value)}
                    />
                  </div>
                )}

                {customKind === 'spend_money' && (
                  <div>
                    <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                      Amount (USD)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={customSpend}
                      onChange={(e) => setCustomSpend(e.target.value)}
                    />
                  </div>
                )}

                <button type="button" className="btn btn-amber" onClick={runCustomProbe}>
                  <CheckCircle2 size={15} /> Test Against Seatbelt
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="footer">
        AI Seatbelt · Open `.seatbelt` v1.0 Policy Standard · Human brakes &amp; time-machine for autonomous agents.
      </footer>
    </div>
  );
}
