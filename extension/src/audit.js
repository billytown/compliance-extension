'use strict';

const fs = require('fs');
const { closestMatch } = require('./typosquat');

const SEVERITY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, INFO: 3 };

/**
 * Days since the extension folder was last modified.
 * A rough heuristic proxy for "recently installed/updated".
 * @param {string} extensionPath
 * @returns {number|null}
 */
function recencyDays(extensionPath) {
  if (!extensionPath) return null;
  try {
    const stat = fs.statSync(extensionPath);
    const ms = Date.now() - stat.mtimeMs;
    return Math.floor(ms / (1000 * 60 * 60 * 24));
  } catch (_) {
    return null;
  }
}

function makeFinding(severity, ext, reason, evidence, notes) {
  return {
    severity,
    id: ext.id,
    version: ext.version,
    publisher: ext.publisher,
    displayName: ext.displayName || ext.id,
    reason,
    evidence: evidence || null,
    notes: notes || null
  };
}

/**
 * Audit engine. Pure function: does not touch the VS Code API.
 *
 * @param {Array<{id:string,version:string,publisher:string,name:string,displayName:string,isBuiltin:boolean,extensionPath:string}>} installed
 * @param {object} intel       Contents of threat-intel.json
 * @param {object} reference   Contents of reference.json
 * @param {{recentInstallDays:number}} options
 * @returns {{findings:Array, summary:object}}
 */
function auditExtensions(installed, intel, reference, options) {
  const opts = Object.assign({ recentInstallDays: 14 }, options || {});
  const findings = [];

  const malicious = intel.maliciousPackages || [];
  // id -> entry
  const badById = new Map();
  // "id@version" -> entry
  const badByExact = new Map();
  for (const p of malicious) {
    const idLower = String(p.id || '').toLowerCase();
    if (!idLower) continue;
    badById.set(idLower, p);
    if (Array.isArray(p.versions)) {
      for (const v of p.versions) {
        badByExact.set(`${idLower}@${v}`, p);
      }
    }
  }
  const badPublishers = new Set(
    (intel.maliciousPublishers || []).map((s) => String(s).toLowerCase())
  );

  const verifiedPublishers = new Set(
    (reference.verifiedPublishers || []).map((s) => String(s).toLowerCase())
  );
  const popularIds = (reference.popularExtensions || []).map((p) =>
    typeof p === 'string' ? p : p.id
  );
  const popularPublishers = (reference.popularPublishers || []).map((s) =>
    String(s).toLowerCase()
  );

  let auditedCount = 0;

  for (const ext of installed) {
    if (ext.isBuiltin) continue;
    auditedCount++;
    const idLower = String(ext.id).toLowerCase();
    const publisherLower = String(ext.publisher || '').toLowerCase();
    const recent = recencyDays(ext.extensionPath);
    const recentNote =
      recent !== null && recent <= opts.recentInstallDays
        ? `Installed/updated ${recent} day(s) ago.`
        : null;

    // 1) Exact known-malicious version match.
    const exactKey = `${idLower}@${ext.version}`;
    if (badByExact.has(exactKey)) {
      const e = badByExact.get(exactKey);
      findings.push(
        makeFinding(
          'CRITICAL',
          ext,
          'Exact version flagged as malicious in threat intel',
          { campaign: e.campaign, source: e.source, ref: e.ref },
          recentNote
        )
      );
      continue;
    }

    // 2) Whole package/publisher present in threat intel.
    if (badById.has(idLower)) {
      const e = badById.get(idLower);
      findings.push(
        makeFinding(
          'CRITICAL',
          ext,
          'Package flagged as malicious in threat intel',
          { campaign: e.campaign, source: e.source, ref: e.ref },
          recentNote
        )
      );
      continue;
    }
    if (badPublishers.has(publisherLower)) {
      findings.push(
        makeFinding(
          'CRITICAL',
          ext,
          'Publisher flagged as malicious in threat intel',
          { publisher: ext.publisher },
          recentNote
        )
      );
      continue;
    }

    // If the publisher is trusted, skip the typosquat heuristics
    // (reduces false positives on legit extensions with similar names).
    if (verifiedPublishers.has(publisherLower)) {
      if (recentNote) {
        findings.push(
          makeFinding('INFO', ext, 'Recently installed (review the change)', null, recentNote)
        );
      }
      continue;
    }

    // 3a) Typosquatting of the id against popular extensions.
    const tsId = closestMatch(ext.id, popularIds);
    if (tsId && tsId.distance > 0 && tsId.distance <= 2) {
      findings.push(
        makeFinding(
          'HIGH',
          ext,
          `Possible typosquatting of "${tsId.match}" (distance ${tsId.distance})`,
          { lookalikeOf: tsId.match, distance: tsId.distance },
          recentNote
        )
      );
      continue;
    }

    // 3b) Typosquatting of the publisher against popular publishers.
    const tsPub = closestMatch(publisherLower, popularPublishers);
    if (tsPub && tsPub.distance > 0 && tsPub.distance <= 1) {
      findings.push(
        makeFinding(
          'HIGH',
          ext,
          `Publisher resembles "${tsPub.match}" (possible impersonation)`,
          { lookalikeOf: tsPub.match, distance: tsPub.distance },
          recentNote
        )
      );
      continue;
    }

    // 4) Unverified publisher.
    findings.push(
      makeFinding(
        'MEDIUM',
        ext,
        'Publisher not in the trust list (review manually)',
        { publisher: ext.publisher },
        recentNote
      )
    );
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const summary = {
    audited: auditedCount,
    total: installed.length,
    critical: findings.filter((f) => f.severity === 'CRITICAL').length,
    high: findings.filter((f) => f.severity === 'HIGH').length,
    medium: findings.filter((f) => f.severity === 'MEDIUM').length,
    info: findings.filter((f) => f.severity === 'INFO').length
  };

  return { findings, summary };
}

module.exports = { auditExtensions, recencyDays, SEVERITY_ORDER };
