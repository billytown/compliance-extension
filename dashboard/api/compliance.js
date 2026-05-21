// GET /api/compliance — compliance aggregate for the dashboard.
import { getDb, ensureSchema, config, statusFor, safeEqual } from './_db.js';

export default async function handler(req, res) {
  // Same-origin (dashboard served from /public on this project) — no CORS
  // header needed. Dropping the wildcard prevents cross-origin pages from
  // reading aggregate compliance data even if they obtain the token.
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const { dashboardToken, staleHours, minVersion } = config();
  if (dashboardToken) {
    // Authorization header only. The previous ?token=... fallback leaked the
    // token into access logs, browser history and Referer headers.
    const auth = req.headers['authorization'] || '';
    const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!safeEqual(provided, dashboardToken)) {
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
    console.error('compliance handler error:', err);
    res.status(500).json({ error: 'internal error' });
  }
}
