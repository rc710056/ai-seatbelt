<div align="center">

# 🛡️ AI Seatbelt

### *The Human-in-the-Loop Agent Firewall, Pre-Flight Card & 1-Click Time-Machine*

[![Open Standard](https://img.shields.io/badge/Policy-.seatbelt%20v1.0-f59e0b?style=for-the-badge)](./SPECIFICATION.md)
[![Anti-Fatigue UX](https://img.shields.io/badge/Psychology-Zero%20Alert%20Fatigue-10b981?style=for-the-badge)](#-why-humans-ignore-traditional-security-warnings)
[![Real Engine + UI](https://img.shields.io/badge/Stack-Local%20Time--Machine%20%2B%20Visual%20UI-ef4444?style=for-the-badge)](#-quick-start-engine--ui)

**Autonomous AI agents (OpenClaw, browser agents, coding agents) can edit files, send emails, and spend money.**  
**AI Seatbelt gives normal humans the brakes, a plain-English Pre-Flight Card, and a 1-Click Rewind button.**

[Read Anti-Fatigue Design](#-why-humans-ignore-traditional-security-warnings) · [Policy Spec](./SPECIFICATION.md) · [Safe Mode Presets](./policies) · [Local Engine](./engine) · [Visual Studio](./platform)

</div>

---

## 🚨 Why Humans Ignore Traditional Security Warnings

Developer firewalls fail normal people because they create **Alert Fatigue**:
* Show 30 lines of raw file paths and JSON logs → humans get overwhelmed and mash **"Allow All"** blindly (just like website cookie banners).
* Pause on harmless read operations → humans turn the safety tool off out of frustration.

**AI Seatbelt solves this with the 3-Tier Blast-Radius Model:**

| Tier | What the Agent Is Doing | User Experience | Safety Guarantee |
| :--- | :--- | :--- | :--- |
| 🟢 **SILENT** | Reading files, inspecting workspace | **Zero popups** | Read-only; zero state changed |
| 🟡 **REWINDABLE** | Editing or creating local files | **Auto-checkpointed smoothly** | Snapshot taken *before* edit; **1-Click Rewind** restores everything |
| 🔴 **PRE-FLIGHT LOCK** | Emailing humans, deleting files, touching `.env`/keys, spending money, running shell commands | **Hard pause with a 2-second Human Card** | Answers *Who gets affected?*, *Can it be undone?*, and *Worst-case cost?* |

---

## ✈️ How the Pre-Flight & Time-Machine Loop Works

```mermaid
flowchart LR
    A[Autonomous Agent Proposes Action] --> B[Seatbelt Policy Firewall]
    B -->|Read Only| C[SILENT: Allowed with 0 Friction]
    B -->|Local Edit| D[Auto-Snapshot Taken]
    D --> E[REWINDABLE: Edit Applied + Undo Ready]
    B -->|External / Delete / Spend / Secret| F[PRE-FLIGHT LOCK: 2-Sec Human Card]
    F -->|Human Clicks Block| G[Action Stopped + Logged]
    F -->|Human Clicks Allow Once| H[Executed & Audited]
    E & H --> I[1-Click Time-Machine Rewind Anytime]
```

---

## 📦 What Ships in This Repository

1. **Real Local Snapshot & Policy Engine (`/engine`):**
   * Zero-dependency Node.js firewall (`seatbelt.mjs`), CLI (`cli.mjs`), and local API bridge (`server.mjs`) that **physically snapshots folders**, intercepts unsafe actions, path-jails writes inside your workspace, and **rewinds real files on disk**.
2. **Safe-Mode Policy Presets (`/policies`):**
   * `personal-os-safe.seatbelt.json`, `finance-vault-strict.seatbelt.json`, and `autonomous-overnight.seatbelt.json`.
3. **Visual Pre-Flight & Time-Machine Studio (`/platform`):**
   * Works **both** in **Live Local Mode** (connected to `engine/server.mjs` guarding `demo-workspace/`) **and** in **Instant Browser Sandbox Mode** (zero backend required) to test rogue agent runs (*Rogue Cleanup*, *Runaway Client Emailer*, *Secret Key Leak*) and hit **1-Click Rewind**.

---

## 🚀 Quick Start (Engine + UI)

### Option A: Visual Studio + Live Local Time-Machine (Full Real Disk Rewind)
```bash
# Terminal 1: Start the local snapshot & rewind engine (http://127.0.0.1:4190)
node engine/server.mjs

# Terminal 2: Start the visual Pre-Flight & Time-Machine UI
cd platform
npm install
npm run dev
```

### Option B: CLI Time-Machine Only
```bash
node engine/cli.mjs snapshot ./demo-workspace "Before AI cleanup"
node engine/cli.mjs list ./demo-workspace
node engine/cli.mjs rewind ./demo-workspace <snapshotId>
```
