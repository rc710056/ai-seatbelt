# The `.seatbelt` Policy Specification (v1.0)

Policies are plain-English JSON rulebooks controlling when an autonomous agent runs silently, when it must take a Time-Machine snapshot first, and when it must hard-pause for a Human Pre-Flight Card.

```json
{
  "id": "personal-os-safe",
  "name": "Personal OS Safe",
  "rules": {
    "max_external_recipients": 1,
    "max_spend_usd_without_lock": 0,
    "block_secret_access": true,
    "lock_all_deletes": true,
    "lock_external_comms": true,
    "lock_shell_commands": true
  }
}
```

## Blast-Radius Classification Contract

Every evaluated action returns:
- `tier`: `"SILENT"` | `"REWINDABLE"` | `"PRE_FLIGHT_LOCK"`
- `reversible`: `boolean`
- `who_affected`: Plain-English human/system target
- `worst_case`: Concrete downside if the agent hallucinated
- `rule_triggered`: Which policy rule intercepted the action
