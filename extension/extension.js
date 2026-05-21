'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');

const pkg = require('./package.json');
const { auditExtensions } = require('./src/audit');
const { renderReportHtml } = require('./src/report');

let statusBarItem;
let lastResult = null; // { findings, summary, meta }

function activate(context) {
  statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  statusBarItem.command = 'extAudit.run';
  context.subscriptions.push(statusBarItem);

  context.subscriptions.push(
    vscode.commands.registerCommand('extAudit.run', () =>
      runAudit(context, { interactive: true })
    ),
    vscode.commands.registerCommand('extAudit.export', () =>
      exportReport(context)
    )
  );

  const cfg = vscode.workspace.getConfiguration('extAudit');
  if (cfg.get('runOnStartup')) {
    // Small delay so we don't compete with other extensions activating.
    setTimeout(() => runAudit(context, { interactive: false }), 2500);
  }
}

function deactivate() {}

/** Reads and parses a local JSON file; returns {} on failure. */
function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return {};
  }
}

/** Downloads JSON over HTTPS with a timeout. Resolves null on failure. */
function fetchJson(url, timeoutMs) {
  return new Promise((resolve) => {
    try {
      const req = https.get(url, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (_) {
            resolve(null);
          }
        });
      });
      req.on('error', () => resolve(null));
      req.setTimeout(timeoutMs || 5000, () => {
        req.destroy();
        resolve(null);
      });
    } catch (_) {
      resolve(null);
    }
  });
}

/** Maps the VS Code extension API objects to the shape the engine expects. */
function collectInstalled() {
  return vscode.extensions.all.map((e) => {
    const pj = e.packageJSON || {};
    const id = e.id;
    const publisher = pj.publisher || (id.includes('.') ? id.split('.')[0] : '');
    const name = id.includes('.') ? id.split('.').slice(1).join('.') : id;
    return {
      id,
      version: pj.version || '0.0.0',
      publisher,
      name,
      displayName: pj.displayName || name,
      isBuiltin: !!(e.packageJSON && e.packageJSON.isBuiltin) || isBuiltinPath(e),
      extensionPath: e.extensionUri ? e.extensionUri.fsPath : e.extensionPath
    };
  });
}

function isBuiltinPath(e) {
  const p = e.extensionUri ? e.extensionUri.fsPath : e.extensionPath || '';
  // Built-in extensions live inside the VS Code installation directory.
  return /[\\/]resources[\\/]app[\\/]extensions[\\/]/.test(p);
}

async function loadIntel(context) {
  const dataDir = path.join(context.extensionPath, 'data');
  const localIntel = readJson(path.join(dataDir, 'threat-intel.json'));
  const reference = readJson(path.join(dataDir, 'reference.json'));

  const url = vscode.workspace.getConfiguration('extAudit').get('threatIntelUrl');
  let intel = localIntel;
  let intelVersion = localIntel.version || 'local';
  if (url && /^https:\/\//i.test(url)) {
    const remote = await fetchJson(url, 5000);
    if (remote && Array.isArray(remote.maliciousPackages)) {
      intel = remote;
      intelVersion = remote.version || 'remote';
    }
  }
  return { intel, reference, intelVersion };
}

async function runAudit(context, { interactive }) {
  const { intel, reference, intelVersion } = await loadIntel(context);
  const cfg = vscode.workspace.getConfiguration('extAudit');
  const installed = collectInstalled();

  const result = auditExtensions(installed, intel, reference, {
    recentInstallDays: cfg.get('recentInstallDays') || 14
  });

  const meta = {
    host: os.hostname(),
    user: os.userInfo().username,
    platform: process.platform,
    generatedAt: new Date().toISOString(),
    intelVersion
  };
  lastResult = { ...result, meta };

  updateStatusBar(result.summary);
  maybeReport(cfg, lastResult);

  const openMode = cfg.get('openReportOn') || 'findings';
  const hasActionable = result.summary.critical + result.summary.high > 0;
  const shouldOpen =
    openMode === 'always' ||
    (openMode === 'findings' && result.findings.length > 0) ||
    (interactive && openMode !== 'never');

  if (shouldOpen) {
    showReport(context, lastResult);
  }

  if (!interactive && hasActionable) {
    vscode.window
      .showWarningMessage(
        `Extension audit: ${result.summary.critical} critical, ${result.summary.high} high.`,
        'View report'
      )
      .then((sel) => {
        if (sel === 'View report') showReport(context, lastResult);
      });
  } else if (interactive && !hasActionable && result.findings.length === 0) {
    vscode.window.showInformationMessage(
      'Extension audit: no findings with the current threat intel.'
    );
  }
}

function updateStatusBar(summary) {
  if (!statusBarItem) return;
  const actionable = summary.critical + summary.high;
  if (actionable > 0) {
    statusBarItem.text = `$(shield) Ext: ${actionable}`;
    statusBarItem.tooltip = `${summary.critical} critical, ${summary.high} high — click to view`;
    statusBarItem.backgroundColor = new vscode.ThemeColor(
      'statusBarItem.warningBackground'
    );
  } else {
    statusBarItem.text = '$(shield) Ext: OK';
    statusBarItem.tooltip = `No actionable findings (${summary.medium} medium, ${summary.info} info)`;
    statusBarItem.backgroundColor = undefined;
  }
  statusBarItem.show();
}

let panel = null;
function showReport(context, data) {
  if (!panel) {
    panel = vscode.window.createWebviewPanel(
      'extAuditReport',
      'Extension audit',
      vscode.ViewColumn.Active,
      { enableScripts: false, retainContextWhenHidden: true }
    );
    panel.onDidDispose(() => (panel = null));
  }
  panel.webview.html = renderReportHtml(data, data.meta);
  panel.reveal();
}

function buildPayload(data) {
  return {
    schema: 'extaudit.report/v1',
    auditorVersion: pkg.version,
    meta: data.meta,
    summary: data.summary,
    findings: data.findings
  };
}

// Sends the report to the collector if an endpoint is configured (heartbeat).
function maybeReport(cfg, data) {
  const endpoint = (cfg.get('reportEndpoint') || '').trim();
  if (!endpoint) return;
  let url;
  try {
    url = new URL(endpoint);
  } catch (_) {
    return;
  }
  // HTTPS-only: report payload contains hostname, username, OS and the bearer
  // token. Refuse to send it over plaintext, even if the user misconfigures.
  if (url.protocol !== 'https:') return;

  const token = (cfg.get('reportToken') || '').trim();
  const body = JSON.stringify(buildPayload(data));
  const headers = {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body)
  };
  if (token) headers['authorization'] = `Bearer ${token}`;

  const req = https.request(
    {
      method: 'POST',
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      headers
    },
    (res) => {
      res.resume(); // discard the response; reporting is best-effort
    }
  );
  req.on('error', () => {
    /* silent: don't bother the dev if the collector is unreachable */
  });
  req.setTimeout(5000, () => req.destroy());
  req.write(body);
  req.end();
}

async function exportReport(context) {
  if (!lastResult) {
    await runAudit(context, { interactive: false });
  }
  if (!lastResult) {
    vscode.window.showErrorMessage('No audit results to export.');
    return;
  }

  const payload = buildPayload(lastResult);

  const defaultName = `extaudit-${os.hostname()}-${Date.now()}.json`;
  const uri = await vscode.window.showSaveDialog({
    saveLabel: 'Export report',
    defaultUri: vscode.Uri.file(path.join(os.homedir(), defaultName)),
    filters: { JSON: ['json'] }
  });
  if (!uri) return;

  try {
    fs.writeFileSync(uri.fsPath, JSON.stringify(payload, null, 2), 'utf8');
    vscode.window.showInformationMessage(`Report exported: ${uri.fsPath}`);
  } catch (err) {
    vscode.window.showErrorMessage(`Could not export: ${err.message}`);
  }
}

module.exports = { activate, deactivate };
