// GET /api/compliance — compliance aggregate for the dashboard.
import { getDb, ensureSchema, config, statusFor } from './_db.js';

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const { dashboardToken, staleHours, minVersion } = config();
  if (dashboardToken) {
    let provided = '';
    const auth = req.headers['authorization'] || '';
    if (auth.startsWith('Bearer ')) provided = auth.slice(7);
    if (!provided) {
      try {
        provided = new URL(req.url, 'http://x').searchParams.get('token') || '';
      } catch (_) {
        /* noop */
      }
    }
    if (provided !== dashboardToken) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
  }

  try {
    await ensureSchema();
    const rs = await getDb().execute(
      `SELECT * FROM compliance_reports ORDER BY critical DESC, high DESC, last_seen ASC`
    );
    const now = Date.now();
    const devices = rs.rows.map((r) => {
      const st = statusFor(r, now, staleHours, minVersion);
      return {
        host: r.host,
        user: r.username,
        platform: r.platform,
        auditorVersion: r.auditor_version,
        intelVersion: r.intel_version,
        critical: r.critical,
        high: r.high,
        medium: r.medium,
        info: r.info,
        lastSeen: r.last_seen,
        ageHours: Math.round(st.ageHours * 10) / 10,
        status: st.status
      };
    });
    const count = (s) => devices.filter((d) => d.status === s).length;
    res.status(200).json({
      generatedAt: new Date(now).toISOString(),
      policy: { staleHours, minAuditorVersion: minVersion },
      summary: {
        total: devices.length,
        compliant: count('compliant'),
        atRisk: count('at-risk'),
        stale: count('stale'),
        outdatedAgent: count('outdated-agent')
      },
      devices
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
