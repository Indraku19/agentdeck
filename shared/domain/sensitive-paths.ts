const SENSITIVE_BASENAME_EXACT = new Set([
  '.env',
  '.npmrc',
  '.netrc',
  '.pypirc',
  'auth.json',
  'credentials.json',
]);
const SENSITIVE_EXTS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore', '.sqlite', '.db']);

export function isSensitivePath(relativePath: string): boolean {
  const normalized = relativePath.replaceAll('\\', '/');
  const parts = normalized.split('/').filter(Boolean);
  const name = parts.at(-1) ?? '';
  const lower = name.toLowerCase();
  if (parts.some((p) => p === '.env' || p.startsWith('.env.'))) return true;
  if (SENSITIVE_BASENAME_EXACT.has(lower)) return true;
  if (lower.startsWith('id_rsa') || lower.startsWith('id_ed25519')) return true;
  for (const ext of SENSITIVE_EXTS) {
    if (lower.endsWith(ext)) return true;
  }
  if (/^(?:.*secret.*|.*credentials.*|cookies.*|token.*)\.(json|ya?ml|txt|ini|conf|toml)$/i.test(lower)) {
    return true;
  }
  return false;
}

