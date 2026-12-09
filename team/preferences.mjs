import { Problem, ensure } from './http.mjs';

// Per-identity theming preferences (WAO color system v1, registration protocol v1).
// Stored on the identity record (net_entities.profile): `theme` is a free-form theme
// name; `preferences` holds palette / mode / density. Defaults are complete — nobody
// has to personalize anything to use the platform.
//
// Non-bendable rule (color system rule 4): semantic colors stay global. A personalized
// palette may shift surfaces and accents, never the meaning of danger red, the amber
// action/reward color, success green, or the reputation tier hues. Payloads that try
// to remap a semantic meaning are rejected, not silently reinterpreted.
export const PREFERENCE_VALUES = {
  palette: ['default', 'high-contrast', 'warm', 'cool'],
  mode: ['light', 'dark', 'system'],
  density: ['comfortable', 'compact'],
};
export const PREFERENCE_DEFAULTS = { palette: 'default', mode: 'system', density: 'comfortable' };
const SEMANTIC_KEYS = new Set([
  'danger', 'action', 'reward', 'success', 'error', 'info', 'tier', 'tiers', 'tierhues',
  'semantic', 'semantics', 'colors', 'colour', 'colours', 'accent', 'red', 'amber', 'green',
]);

export function validatePreferences(input) {
  if (input === undefined || input === null) return {};
  ensure(typeof input === 'object' && !Array.isArray(input), 400, 'Preferences must be an object.', { code: 'invalid_preferences' });
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    ensure(!SEMANTIC_KEYS.has(key.toLowerCase()), 400,
      `Semantic colors cannot be overridden: '${key}' is fixed by the WAO color system. Personalize palette, mode, density or theme instead.`,
      { code: 'semantic_override_forbidden' });
    if (key === 'theme') {
      ensure(typeof value === 'string' && value.length >= 1 && value.length <= 60, 400, 'theme must be a string of 1–60 characters.', { code: 'invalid_preferences' });
      out.theme = value;
      continue;
    }
    ensure(Object.hasOwn(PREFERENCE_VALUES, key), 400, `Unknown preference '${key}'. Allowed: palette, mode, density, theme.`, { code: 'invalid_preferences' });
    ensure(PREFERENCE_VALUES[key].includes(value), 400, `${key} must be one of: ${PREFERENCE_VALUES[key].join(', ')}.`, { code: 'invalid_preferences' });
    out[key] = value;
  }
  return out;
}

// The effective preferences for an identity: stored values over the complete defaults.
export function preferencesOf(entity) {
  let profile = {};
  try { profile = entity?.profile ? JSON.parse(entity.profile) : {}; } catch { profile = {}; }
  const stored = profile.preferences ?? {};
  return {
    theme: profile.theme ?? null,
    palette: stored.palette ?? PREFERENCE_DEFAULTS.palette,
    mode: stored.mode ?? PREFERENCE_DEFAULTS.mode,
    density: stored.density ?? PREFERENCE_DEFAULTS.density,
  };
}

// Merge validated preferences into an entity profile object (mutates and returns it).
export function applyPreferences(profile, validated) {
  const next = { ...(profile ?? {}) };
  const { theme, ...rest } = validated;
  if (theme !== undefined) next.theme = theme;
  if (Object.keys(rest).length) next.preferences = { ...(next.preferences ?? {}), ...rest };
  return next;
}
