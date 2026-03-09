import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');

const CSS = `
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

:root {
  --bg: #0a0a0a;
  --bg-2: #111111;
  --border: #1e1e1e;
  --text: #e5e5e5;
  --muted: #777;
  --accent: #4ade80;
  --accent-dim: rgba(74, 222, 128, 0.08);
  --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  --mono: 'JetBrains Mono', 'Fira Code', 'Cascadia Code', ui-monospace, monospace;
  --max-w: 1100px;
}

html { font-size: 16px; color-scheme: dark; }

body {
  background: var(--bg);
  color: var(--text);
  font-family: var(--font);
  line-height: 1.6;
  min-height: 100vh;
}

a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }

header {
  border-bottom: 1px solid var(--border);
  padding: 1.1rem 1.5rem;
}

nav {
  max-width: var(--max-w);
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 1.25rem;
}

.logo,
nav a {
  font-family: var(--mono);
  font-size: 0.86rem;
}

.logo {
  color: var(--text);
  font-weight: 700;
  margin-right: auto;
}

main {
  max-width: var(--max-w);
  margin: 0 auto;
  padding: 2rem 1.5rem 3rem;
}

footer {
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-family: var(--mono);
  font-size: 0.78rem;
  margin-top: 2rem;
  padding: 1.25rem 1.5rem 2rem;
  text-align: center;
}

.hero-tag,
.metric-label,
.panel-label,
.field label {
  color: var(--accent);
  font-family: var(--mono);
  font-size: 0.72rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.btn {
  align-items: center;
  background: var(--accent-dim);
  border: 1px solid rgba(74, 222, 128, 0.3);
  border-radius: 6px;
  color: var(--accent);
  cursor: pointer;
  display: inline-flex;
  font-family: var(--mono);
  font-size: 0.85rem;
  justify-content: center;
  min-height: 48px;
  padding: 0.75rem 1rem;
}

.watch-shell {
  display: grid;
  gap: 1.5rem;
}

.watch-hero {
  background:
    radial-gradient(circle at top right, rgba(74, 222, 128, 0.14), transparent 28%),
    linear-gradient(180deg, rgba(17, 17, 17, 0.96), rgba(10, 10, 10, 0.98));
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1.5rem;
}

.watch-hero h1 {
  font-size: clamp(1.8rem, 5vw, 3rem);
  letter-spacing: -0.03em;
  line-height: 1.05;
  margin: 0.75rem 0;
  max-width: 14ch;
}

.watch-hero > p:not(.hero-tag) {
  color: var(--muted);
  max-width: 62rem;
}

.watch-controls {
  align-items: end;
  display: flex;
  flex-wrap: wrap;
  gap: 0.8rem;
  margin-top: 1.5rem;
}

.field {
  display: flex;
  flex: 1 1 18rem;
  flex-direction: column;
  gap: 0.4rem;
}

.field label {
  color: var(--muted);
}

.input,
.select {
  background: rgba(10, 10, 10, 0.9);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font: inherit;
  padding: 0.8rem 0.9rem;
  width: 100%;
}

.input:focus,
.select:focus {
  border-color: var(--accent);
  outline: none;
}

.status-bar,
.metric-card,
.panel {
  background: var(--bg-2);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.status-bar {
  align-items: center;
  display: flex;
  gap: 0.65rem;
  padding: 0.95rem 1rem;
}

.dot {
  animation: pulse 2.5s ease-in-out infinite;
  background: var(--accent);
  border-radius: 50%;
  flex-shrink: 0;
  height: 7px;
  width: 7px;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.25; }
}

.status-bar span,
.metric-copy,
.panel-header p:last-child,
.row-copy,
.row-meta,
.watch-footer,
.empty-card {
  color: var(--muted);
}

.watch-grid,
.two-col {
  display: grid;
  gap: 1rem;
}

.watch-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.two-col {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
}

.metric-card,
.panel {
  padding: 1.15rem;
}

.metric-value {
  font-size: 2rem;
  line-height: 1;
  margin: 0.7rem 0 0.35rem;
}

.panel {
  display: grid;
  gap: 1rem;
}

.panel-header,
.row-top {
  align-items: center;
  display: flex;
  gap: 1rem;
  justify-content: space-between;
}

.stack {
  display: grid;
  gap: 0.85rem;
}

.wallet-row,
.event-row,
.empty-card {
  background: rgba(255, 255, 255, 0.01);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.95rem;
}

.empty-card {
  border-style: dashed;
}

.row-top {
  margin-bottom: 0.5rem;
}

.row-title {
  font-weight: 600;
}

.mono {
  font-family: var(--mono);
}

.pill {
  align-items: center;
  border: 1px solid var(--border);
  border-radius: 999px;
  display: inline-flex;
  font-family: var(--mono);
  font-size: 0.72rem;
  padding: 0.2rem 0.55rem;
}

.pill-high,
.pill-critical {
  background: rgba(248, 113, 113, 0.08);
  border-color: rgba(248, 113, 113, 0.45);
  color: #fca5a5;
}

.pill-medium {
  background: rgba(251, 191, 36, 0.08);
  border-color: rgba(251, 191, 36, 0.4);
  color: #fcd34d;
}

.pill-low,
.pill-ok {
  background: rgba(74, 222, 128, 0.08);
  border-color: rgba(74, 222, 128, 0.35);
  color: var(--accent);
}

.watch-footer {
  font-size: 0.84rem;
}

@media (max-width: 860px) {
  .watch-grid,
  .two-col {
    grid-template-columns: 1fr;
  }
}
`.trim();

function html(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="0watch dashboard for tracked wallets, transactions, and risk alerts.">
  <title>${title}</title>
  <style>${CSS}</style>
</head>
<body>
  <header>
    <nav>
      <a href="/" class="logo">0watch</a>
      <a href="/watch">dashboard</a>
      <a href="https://github.com/zero-agent/0watch" target="_blank" rel="noopener">github</a>
    </nav>
  </header>
  <main>${body}</main>
  <footer>0watch standalone dashboard build.</footer>
</body>
</html>`;
}

function buildWatch(): string {
  const script = `
const state = {
  apiBase: '',
  wallets: [],
  transactions: [],
  alerts: [],
  lastUpdated: null,
};

const els = {
  apiBase: document.getElementById('api-base'),
  walletFilter: document.getElementById('wallet-filter'),
  refresh: document.getElementById('refresh'),
  summary: document.getElementById('watch-summary'),
  wallets: document.getElementById('wallet-list'),
  transactions: document.getElementById('tx-list'),
  alerts: document.getElementById('alert-list'),
  walletCount: document.getElementById('wallet-count'),
  txCount: document.getElementById('tx-count'),
  alertCount: document.getElementById('alert-count'),
  lastUpdated: document.getElementById('last-updated'),
};

function guessApiBase() {
  const queryBase = new URLSearchParams(window.location.search).get('api');
  if (queryBase) return queryBase.replace(/\\/$/, '');
  const saved = window.localStorage.getItem('0watch.apiBase');
  if (saved) return saved.replace(/\\/$/, '');
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'http://localhost:3001';
  }
  return window.location.origin.replace(/\\/$/, '');
}

function shortAddress(address) {
  return address ? address.slice(0, 6) + '...' + address.slice(-4) : 'unknown';
}

function formatTime(value) {
  const timestamp = typeof value === 'number' && value < 1e12 ? value * 1000 : value;
  return new Date(timestamp).toLocaleString();
}

function formatRelative(value) {
  const timestamp = typeof value === 'number' && value < 1e12 ? value * 1000 : value;
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return diffMin + 'm ago';
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return diffHr + 'h ago';
  const diffDay = Math.round(diffHr / 24);
  return diffDay + 'd ago';
}

function formatEth(valueWei) {
  try {
    const value = BigInt(valueWei);
    const whole = value / 1000000000000000000n;
    const fraction = (value % 1000000000000000000n).toString().padStart(18, '0').slice(0, 4);
    return fraction === '0000' ? whole.toString() + ' ETH' : whole.toString() + '.' + fraction + ' ETH';
  } catch {
    return valueWei;
  }
}

function severityClass(severity) {
  if (severity === 'critical' || severity === 'high') return 'pill pill-high';
  if (severity === 'medium') return 'pill pill-medium';
  return 'pill pill-low';
}

function txValue(tx) {
  if (tx.txType === 'eth_transfer') return formatEth(tx.valueWei);
  if (tx.decodedData && typeof tx.decodedData.value === 'string') return tx.decodedData.value;
  return tx.txType.replace(/_/g, ' ');
}

async function fetchJson(resourcePath) {
  const res = await fetch(state.apiBase + resourcePath);
  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json.error ? ': ' + json.error : '';
    } catch {}
    throw new Error(res.status + ' ' + res.statusText + detail);
  }
  return res.json();
}

function renderStatus(message, isError) {
  els.summary.innerHTML = '<div class="' + (isError ? 'empty-card' : 'status-bar') + '">' +
    (isError ? '<strong>Fetch failed.</strong> ' : '<span class="dot"></span>') +
    '<span>' + message + '</span></div>';
}

function renderFilters() {
  const current = els.walletFilter.value;
  const options = ['<option value="">All wallets</option>'].concat(
    state.wallets.map((wallet) => {
      const label = wallet.label ? wallet.label + ' · ' + shortAddress(wallet.address) : shortAddress(wallet.address);
      return '<option value="' + wallet.address + '">' + label + '</option>';
    })
  );
  els.walletFilter.innerHTML = options.join('');
  els.walletFilter.value = current;
}

function renderMetrics(filteredTxs, filteredAlerts) {
  els.walletCount.textContent = String(state.wallets.length);
  els.txCount.textContent = String(filteredTxs.length);
  els.alertCount.textContent = String(filteredAlerts.length);
  els.lastUpdated.textContent = state.lastUpdated ? formatTime(state.lastUpdated) : 'never';
}

function renderWallets() {
  if (state.wallets.length === 0) {
    els.wallets.innerHTML = '<div class="empty-card">No watched wallets yet. Add one through <span class="mono">POST /api/wallets</span> and refresh.</div>';
    return;
  }

  const txCounts = new Map();
  const alertCounts = new Map();
  for (const tx of state.transactions) {
    txCounts.set(tx.address, (txCounts.get(tx.address) || 0) + 1);
  }
  for (const alert of state.alerts) {
    alertCounts.set(alert.address, (alertCounts.get(alert.address) || 0) + 1);
  }

  els.wallets.innerHTML = state.wallets.map((wallet) => {
    const label = wallet.label || 'Unlabeled wallet';
    const txCount = txCounts.get(wallet.address) || 0;
    const alertCount = alertCounts.get(wallet.address) || 0;
    return '<div class="wallet-row">' +
      '<div class="row-top"><div><div class="row-title">' + label + '</div><div class="row-meta mono">' + wallet.address + '</div></div>' +
      '<span class="' + (alertCount > 0 ? 'pill pill-high' : 'pill pill-ok') + '">' + (alertCount > 0 ? alertCount + ' alerts' : 'healthy') + '</span></div>' +
      '<div class="row-copy">' + txCount + ' recent transactions indexed for this wallet.</div>' +
      '</div>';
  }).join('');
}

function renderTransactions(filteredTxs) {
  if (filteredTxs.length === 0) {
    els.transactions.innerHTML = '<div class="empty-card">No transactions indexed for the selected wallet scope.</div>';
    return;
  }

  els.transactions.innerHTML = filteredTxs.slice(0, 12).map((item) => {
    const tx = item.tx;
    return '<div class="event-row">' +
      '<div class="row-top"><div class="row-title mono">' + shortAddress(item.address) + '</div>' +
      '<span class="pill pill-ok">' + formatRelative(tx.timestamp) + '</span></div>' +
      '<div class="row-copy">' + tx.txType.replace(/_/g, ' ') + ' · ' + txValue(tx) + '</div>' +
      '<div class="row-meta">Block ' + tx.blockNumber + ' · ' + shortAddress(tx.fromAddress) + ' → ' + shortAddress(tx.toAddress || '') + '</div>' +
      '</div>';
  }).join('');
}

function renderAlerts(filteredAlerts) {
  if (filteredAlerts.length === 0) {
    els.alerts.innerHTML = '<div class="empty-card">No risk alerts for the selected wallet scope.</div>';
    return;
  }

  els.alerts.innerHTML = filteredAlerts.slice(0, 10).map((item) => {
    const alert = item.alert;
    const details = Object.entries(alert.details || {}).slice(0, 2).map(([key, value]) => key + ': ' + String(value)).join(' · ');
    return '<div class="event-row">' +
      '<div class="row-top"><div class="row-title">' + alert.anomalyType.replace(/_/g, ' ') + '</div>' +
      '<span class="' + severityClass(alert.severity) + '">' + alert.severity + '</span></div>' +
      '<div class="row-copy mono">' + shortAddress(item.address) + ' · ' + alert.txHash.slice(0, 12) + '...</div>' +
      '<div class="row-meta">' + formatTime(alert.detectedAt) + (details ? ' · ' + details : '') + '</div>' +
      '</div>';
  }).join('');
}

function render() {
  const wallet = els.walletFilter.value;
  const filteredTxs = wallet ? state.transactions.filter((item) => item.address === wallet) : state.transactions;
  const filteredAlerts = wallet ? state.alerts.filter((item) => item.address === wallet) : state.alerts;
  renderMetrics(filteredTxs, filteredAlerts);
  renderWallets();
  renderTransactions(filteredTxs);
  renderAlerts(filteredAlerts);
}

async function loadDashboard() {
  state.apiBase = els.apiBase.value.trim().replace(/\\/$/, '');
  window.localStorage.setItem('0watch.apiBase', state.apiBase);
  renderStatus('Loading watched wallets, transactions, and alerts from ' + state.apiBase + '/api', false);

  try {
    const walletResponse = await fetchJson('/api/wallets');
    state.wallets = walletResponse.wallets;

    const data = await Promise.all(state.wallets.map(async (wallet) => {
      const [txs, alerts] = await Promise.all([
        fetchJson('/api/wallets/' + wallet.address + '/transactions?limit=6'),
        fetchJson('/api/wallets/' + wallet.address + '/alerts?limit=6'),
      ]);
      return { wallet, txs: txs.transactions, alerts: alerts.alerts };
    }));

    state.transactions = data
      .flatMap((entry) => entry.txs.map((tx) => ({ address: entry.wallet.address, tx })))
      .sort((a, b) => b.tx.timestamp - a.tx.timestamp);
    state.alerts = data
      .flatMap((entry) => entry.alerts.map((alert) => ({ address: entry.wallet.address, alert })))
      .sort((a, b) => b.alert.detectedAt - a.alert.detectedAt);
    state.lastUpdated = Date.now();

    renderFilters();
    render();
    renderStatus('Connected to ' + state.apiBase + '/api. Showing the latest indexed view across wallets.', false);
  } catch (error) {
    renderStatus(String(error.message || error), true);
    els.wallets.innerHTML = '<div class="empty-card">Check that the 0watch API is running and reachable from this browser.</div>';
    els.transactions.innerHTML = '<div class="empty-card">The dashboard requests <span class="mono">/api/wallets</span>, then transactions and alerts for each wallet.</div>';
    els.alerts.innerHTML = '<div class="empty-card">If the site and API are on different origins, set the API base above.</div>';
  }
}

els.apiBase.value = guessApiBase();
els.refresh.addEventListener('click', loadDashboard);
els.walletFilter.addEventListener('change', render);
loadDashboard();
  `.trim();

  const body = `
<div class="watch-shell">
  <div class="watch-hero">
    <p class="hero-tag">0watch live dashboard</p>
    <h1>Agent wallet activity, risk alerts, and recent on-chain moves.</h1>
    <p>This route reads directly from the existing 0watch REST API. Point it at a running API instance and it will pull watched wallets, recent transactions, and anomaly alerts without any extra backend layer.</p>
    <div class="watch-controls">
      <div class="field">
        <label for="api-base">API base</label>
        <input id="api-base" class="input mono" type="text" placeholder="http://localhost:3001">
      </div>
      <div class="field">
        <label for="wallet-filter">Wallet scope</label>
        <select id="wallet-filter" class="select mono">
          <option value="">All wallets</option>
        </select>
      </div>
      <button id="refresh" class="btn" type="button">Refresh data</button>
    </div>
  </div>

  <div id="watch-summary" class="status-bar">
    <span class="dot"></span>
    <span>Waiting for dashboard data.</span>
  </div>

  <div class="watch-grid">
    <div class="metric-card">
      <p class="metric-label">Tracked wallets</p>
      <p id="wallet-count" class="metric-value">0</p>
      <p class="metric-copy">Addresses registered in the watch list.</p>
    </div>
    <div class="metric-card">
      <p class="metric-label">Recent transactions</p>
      <p id="tx-count" class="metric-value">0</p>
      <p class="metric-copy">Latest indexed transactions in the current wallet scope.</p>
    </div>
    <div class="metric-card">
      <p class="metric-label">Risk alerts</p>
      <p id="alert-count" class="metric-value">0</p>
      <p class="metric-copy">Anomalies surfaced by the 0watch detector.</p>
    </div>
  </div>

  <div class="two-col">
    <section class="panel">
      <div class="panel-header">
        <div>
          <p class="panel-label">Tracked wallets</p>
          <p>Labels, addresses, and alert pressure.</p>
        </div>
        <p>Updated <span id="last-updated">never</span></p>
      </div>
      <div id="wallet-list" class="stack"></div>
    </section>

    <section class="panel">
      <div class="panel-header">
        <div>
          <p class="panel-label">Risk alerts</p>
          <p>Latest anomaly detections across the selected wallet scope.</p>
        </div>
      </div>
      <div id="alert-list" class="stack"></div>
    </section>
  </div>

  <section class="panel">
    <div class="panel-header">
      <div>
        <p class="panel-label">Recent transactions</p>
        <p>Most recent indexed activity for the selected wallet scope.</p>
      </div>
    </div>
    <div id="tx-list" class="stack"></div>
  </section>

  <p class="watch-footer">Default API target is inferred from the current origin, with <span class="mono">http://localhost:3001</span> used on localhost. Override it above or pass <span class="mono">?api=https://your-api-host</span>.</p>
</div>
<script>${script}</script>`;

  return html('0watch dashboard', body);
}

function write(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf-8');
  console.log(`  built ${path.relative(ROOT, filePath)}`);
}

function build(): void {
  write(path.join(DIST_DIR, 'watch', 'index.html'), buildWatch());
}

build();
