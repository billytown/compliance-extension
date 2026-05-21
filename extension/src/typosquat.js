'use strict';

/**
 * Levenshtein distance between two strings.
 * O(n*m) with a single memory row.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshtein(a, b) {
  a = String(a);
  b = String(b);
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    let curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        prev[j - 1] + cost // substitution
      );
    }
    prev = curr;
  }
  return prev[b.length];
}

/**
 * Finds the closest string within `candidates`.
 * Returns null if the list is empty.
 * @param {string} target
 * @param {string[]} candidates
 * @returns {{match: string, distance: number} | null}
 */
function closestMatch(target, candidates) {
  if (!candidates || candidates.length === 0) return null;
  const t = String(target).toLowerCase();
  let best = null;
  for (const c of candidates) {
    const cand = String(c).toLowerCase();
    const d = levenshtein(t, cand);
    if (best === null || d < best.distance) {
      best = { match: c, distance: d };
      if (d === 0) break;
    }
  }
  return best;
}

module.exports = { levenshtein, closestMatch };
