'use strict';

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SEV_META = {
  CRITICAL: { label: 'Critical', cls: 'sev-critical' },
  HIGH: { label: 'High', cls: 'sev-high' },
  MEDIUM: { label: 'Medium', cls: 'sev-medium' },
  INFO: { label: 'Info', cls: 'sev-info' }
};

function evidenceText(ev) {
  if (!ev) return '';
  const parts = [];
  if (ev.campaign) parts.push(`Campaign: ${ev.campaign}`);
  if (ev.source) parts.push(`Source: ${ev.source}`);
  if (ev.ref) parts.push(`Ref: ${ev.ref}`);
  if (ev.lookalikeOf) parts.push(`Looks like: ${ev.lookalikeOf}`);
  if (typeof ev.distance === 'number') parts.push(`Distance: ${ev.distance}`);
  if (ev.publisher) parts.push(`Publisher: ${ev.publisher}`);
  return parts.join(' · ');
}

/**
 * Renders the report panel HTML.
 * @param {{findings:Array, summary:object}} result
 * @param {object} meta  { host, generatedAt, intelVersion }
 */
function renderReportHtml(result, meta) {
  const { findings, summary } = result;
  const m = meta || {};

  const rows = findings
    .map((f) => {
      const sev = SEV_META[f.severity] || SEV_META.INFO;
      return `
      <tr>
        <td><span class="badge ${sev.cls}">${sev.label}</span></td>
        <td>
          <div class="ext-name">${escapeHtml(f.displayName)}</div>
          <div class="ext-id">${escapeHtml(f.id)}@${escapeHtml(f.version)}</div>
        </td>
        <td>
          <div>${escapeHtml(f.reason)}</div>
          ${f.evidence ? `<div class="evidence">${escapeHtml(evidenceText(f.evidence))}</div>` : ''}
          ${f.notes ? `<div class="notes">${escapeHtml(f.notes)}</div>` : ''}
        </td>
      </tr>`;
    })
    .join('');

  const emptyState = `
    <div class="empty">
      <div class="empty-check">✓</div>
      <div>No suspicious extensions found with the current threat intel.</div>
      <div class="muted">Remember: this is a detection layer, not a security boundary. The authoritative inventory should come out-of-band (EDR/osquery).</div>
    </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  :root { color-scheme: light dark; }
  body {
    font-family: var(--vscode-font-family, -apple-system, system-ui, sans-serif);
    color: var(--vscode-foreground);
    padding: 16px 20px 40px;
    font-size: 13px;
    line-height: 1.5;
  }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .sub { color: var(--vscode-descriptionForeground); margin-bottom: 16px; font-size: 12px; }
  .cards { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }
  .card {
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    border-radius: 8px; padding: 10px 14px; min-width: 90px;
    background: var(--vscode-editorWidget-background, transparent);
  }
  .card .num { font-size: 22px; font-weight: 700; }
  .card .lbl { font-size: 11px; color: var(--vscode-descriptionForeground); text-transform: uppercase; letter-spacing: .04em; }
  .card.crit .num { color: #f14c4c; }
  .card.high .num { color: #ff9b3d; }
  .card.med  .num { color: #e2c08d; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 9px 10px; vertical-align: top; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.2)); }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); }
  .ext-name { font-weight: 600; }
  .ext-id { font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; color: var(--vscode-descriptionForeground); }
  .evidence { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 3px; }
  .notes { font-size: 11px; color: #e2c08d; margin-top: 3px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .sev-critical { background: rgba(241,76,76,.18); color: #f14c4c; }
  .sev-high { background: rgba(255,155,61,.18); color: #ff9b3d; }
  .sev-medium { background: rgba(226,192,141,.18); color: #e2c08d; }
  .sev-info { background: rgba(120,160,255,.18); color: #7aa0ff; }
  .muted { color: var(--vscode-descriptionForeground); font-size: 11px; }
  .empty { text-align: center; padding: 48px 20px; }
  .empty-check { font-size: 42px; color: #3fb950; }
  .footer { margin-top: 22px; font-size: 11px; color: var(--vscode-descriptionForeground); }
  code { font-family: var(--vscode-editor-font-family, monospace); }
</style>
</head>
<body>
  <h1>Extension audit</h1>
  <div class="sub">
    Host: <code>${escapeHtml(m.host || 'unknown')}</code> ·
    ${escapeHtml(m.generatedAt || '')} ·
    Threat intel: <code>${escapeHtml(m.intelVersion || 'local')}</code>
  </div>

  <div class="cards">
    <div class="card crit"><div class="num">${summary.critical}</div><div class="lbl">Critical</div></div>
    <div class="card high"><div class="num">${summary.high}</div><div class="lbl">High</div></div>
    <div class="card med"><div class="num">${summary.medium}</div><div class="lbl">Medium</div></div>
    <div class="card"><div class="num">${summary.info}</div><div class="lbl">Info</div></div>
    <div class="card"><div class="num">${summary.audited}</div><div class="lbl">Audited</div></div>
  </div>

  ${
    findings.length === 0
      ? emptyState
      : `<table>
      <thead><tr><th>Severity</th><th>Extension</th><th>Reason</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`
  }

  <div class="footer">
    Run <code>Extension Audit: Export report (JSON)</code> from the command palette
    to generate a file your pipeline (Turso) can ingest.
  </div>
</body>
</html>`;
}

module.exports = { renderReportHtml };
