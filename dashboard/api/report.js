// POST /api/report — receives the extension report and upserts it by host.
import { getDb, ensureSchema, config, safeEqual } from './_db.js';

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      data += c;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  // No CORS header: this endpoint is called by the VS Code extension over
  // plain HTTPS, not from a browser. Omitting the wildcard prevents a leaked
  // collector token from being abused cross-origin from a malicious page.
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const { collectorToken } = config();
  if (collectorToken) {
    const h = req.headers['authorization'] || '';
    const provided = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!safeEqual(provided, collectorToken)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
  }

  // Vercel parses JSON automatically when req.body is present; otherwise read the stream.
  let payload = req.body;
  if (!payload || typeof payload !== 'object') {
    try {
      payload = JSON.parse((await readBody(req)) || '{}');
    } catch (_) {
      res.status(400).json({ error: 'invalid JSON' });
      return;
    }
  }

  const meta = payload.meta || {};
  const s = payload.summary || {};
  if (!meta.host) {
    res.status(400).json({ error: 'missing meta.host' });
    return;
  }

  try {
    await ensureSchema();
    await getDb().execute({
      sql: `INSERT INTO compliance_reports
              (host, username, platform, auditor_version, intel_version,
               audited, total, critical, high, medium, info, findings, last_seen, received_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
            ON CONFLICT(host) DO UPDATE SET
              username=excluded.username, platform=excluded.platform,
              auditor_version=excluded.auditor_version, intel_version=excluded.intel_version,
              audited=excluded.audited, total=excluded.total,
              critical=excluded.critical, high=excluded.high,
              medium=excluded.medium, info=excluded.info,
              findings=excluded.findings, last_seen=excluded.last_seen,
              received_at=datetime('now')`,
      args: [
        meta.host,
        meta.user || null,
        meta.platform || null,
        payload.auditorVersion || meta.auditorVersion || null,
        meta.intelVersion || null,
        s.audited || 0,
        s.total || 0,
        s.critical || 0,
        s.high || 0,
        s.medium || 0,
        s.info || 0,
        JSON.stringify(payload.findings || []),
        meta.generatedAt || new Date().toISOString()
      ]
    });
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('report handler error:', err);
    res.status(500).json({ error: 'internal error' });
  }
}
