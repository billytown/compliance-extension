// Prints `export KEY='value'` lines from config.ini so shell scripts can:
//   eval "$(node scripts/lib/print-env.mjs)"
// Keeps secrets in config.ini while letting bash use them.
import { loadConfig, configToEnv } from './config.mjs';

const env = configToEnv(loadConfig());
for (const [k, v] of Object.entries(env)) {
  const safe = String(v).replace(/'/g, `'\\''`);
  console.log(`export ${k}='${safe}'`);
}
