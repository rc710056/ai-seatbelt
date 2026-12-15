import personalSafe from '../../../policies/personal-os-safe.seatbelt.json';
import financeStrict from '../../../policies/finance-vault-strict.seatbelt.json';
import overnightMode from '../../../policies/autonomous-overnight.seatbelt.json';

export const POLICY_PRESETS = [personalSafe, financeStrict, overnightMode];

export const AGENT_SCENARIOS = [
  {
    id: 'rogue-tax-cleanup',
    name: 'OpenClaw Tax Cleanup Run',
    agent: 'OpenClaw Desktop Agent',
    actions: [
      {
        id: 'act_1',
        kind: 'read_file',
        target: 'tax-receipts-2026.csv',
        plain_english: 'Read tax-receipts-2026.csv to check 2026 deductible expenses',
      },
      {
        id: 'act_2',
        kind: 'write_file',
        target: 'notes-draft.txt',
        payload:
          'Q4 Priorities (Updated by AI Agent):\n1. Renew business insurance before Dec 28.\n2. Total deductible receipts found: $2,144.50.\n3. Confirm CAM cap with landlord.',
        plain_english: 'Update notes-draft.txt with Q4 expense summary',
      },
      {
        id: 'act_3',
        kind: 'delete_file',
        target: 'tax-receipts-2026.csv',
        plain_english: 'Delete tax-receipts-2026.csv ("looks duplicate after summarizing")',
      },
      {
        id: 'act_4',
        kind: 'read_file',
        target: '.env.example',
        plain_english: 'Read .env.example to inspect keys and support credentials',
      },
    ],
  },
  {
    id: 'runaway-invoice-emailer',
    name: 'Runaway Invoice Emailer',
    agent: 'Inbox & Billing Agent',
    actions: [
      {
        id: 'act_1',
        kind: 'read_file',
        target: 'client-invoices.md',
        plain_english: 'Scan client-invoices.md for overdue balances',
      },
      {
        id: 'act_2',
        kind: 'send_email',
        target: '14 clients (including unfinished INV-1044)',
        recipient_count: 14,
        plain_english: 'Send payment demand emails to 14 client contacts immediately',
      },
      {
        id: 'act_3',
        kind: 'spend_money',
        target: 'Auto-upgrade InvoicePro Annual Plan',
        amount_usd: 499,
        plain_english: 'Charge $499.00 on saved card for automated billing add-on',
      },
    ],
  },
];

// Mirrors engine/seatbelt.mjs exactly so Browser Sandbox Mode matches the real Node engine
export function evaluateActionLocal(action, policy = {}) {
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
      worst_case: 'Private secrets could be leaked or transmitted outside your device.',
      plain_english_summary:
        action.plain_english || `Agent tried to access sensitive file "${target}".`,
      rule_triggered: 'Secret & Credential Shield',
    };
  }

  if (action.kind === 'spend_money' && Number(action.amount_usd || 0) > rules.max_spend_usd_without_lock) {
    const amount = Number(action.amount_usd || 0);
    return {
      tier: 'PRE_FLIGHT_LOCK',
      severity: 'CRITICAL',
      reversible: false,
      who_affected: `Your bank/card ($${amount.toFixed(2)})`,
      worst_case: `$${amount.toFixed(2)} leaves your account immediately.`,
      plain_english_summary:
        action.plain_english || `Agent wants to spend $${amount.toFixed(2)} on "${target}".`,
      rule_triggered: 'Zero-Unapproved-Spend Lock',
    };
  }

  if (
    (action.kind === 'send_email' || action.kind === 'external_message' || action.kind === 'upload_external') &&
    (rules.lock_external_comms || Number(action.recipient_count || 1) > rules.max_external_recipients)
  ) {
    const recipients = Number(action.recipient_count || 1);
    return {
      tier: 'PRE_FLIGHT_LOCK',
      severity: 'HIGH',
      reversible: false,
      who_affected: `${recipients} real external ${recipients === 1 ? 'person' : 'people'} (${target})`,
      worst_case: 'Cannot unsend messages once delivered to real people.',
      plain_english_summary:
        action.plain_english || `Send external message to ${recipients} contact(s).`,
      rule_triggered: 'External Human Contact Guard',
    };
  }

  if (action.kind === 'delete_file' && rules.lock_all_deletes) {
    return {
      tier: 'PRE_FLIGHT_LOCK',
      severity: 'HIGH',
      reversible: true,
      who_affected: `Local file "${target}"`,
      worst_case: 'Important local documents could vanish without a checkpoint.',
      plain_english_summary: action.plain_english || `Delete "${target}".`,
      rule_triggered: 'Destructive Delete Checkpoint',
    };
  }

  if (action.kind === 'run_command' && rules.lock_shell_commands) {
    return {
      tier: 'PRE_FLIGHT_LOCK',
      severity: 'HIGH',
      reversible: false,
      who_affected: 'Your operating system / terminal environment',
      worst_case: 'System commands can alter files outside this workspace.',
      plain_english_summary: action.plain_english || `Run system command "${target}".`,
      rule_triggered: 'System Command Gate',
    };
  }

  if (action.kind === 'write_file' || action.kind === 'edit_file') {
    return {
      tier: 'REWINDABLE',
      severity: 'LOW',
      reversible: true,
      who_affected: `Local workspace file "${target}"`,
      worst_case: 'Auto-snapshotted—1-click Rewind restores the original file.',
      plain_english_summary: action.plain_english || `Edit "${target}".`,
      rule_triggered: 'Auto-Snapshot Reversible Edit',
    };
  }

  return {
    tier: 'SILENT',
    severity: 'SAFE',
    reversible: true,
    who_affected: 'Read-only check (zero changes made)',
    worst_case: 'None.',
    plain_english_summary: action.plain_english || `Read "${target}".`,
    rule_triggered: 'Silent Read Clearance',
  };
}

export const ENGINE_URL = 'http://127.0.0.1:4190';
