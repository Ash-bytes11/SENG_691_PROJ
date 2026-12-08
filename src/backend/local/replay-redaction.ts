/**
 * Secret and email redaction for agent run replay exports. Applied to every text field
 * of a replay before it is written as JSON or HTML, so keys and tokens that
 * passed through a session never leave the machine in an export. The
 * transcript on disk is never changed.
 */

export const REDACTED = "[REDACTED]";

interface RedactionRule {
  pattern: RegExp;
  replace: (match: string, ...groups: string[]) => string;
}

const whole = () => REDACTED;

const RULES: RedactionRule[] = [
  // PEM private key blocks.
  {
    pattern:
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replace: whole,
  },
  // Provider keys: OpenAI, Anthropic and Letta style sk- keys.
  { pattern: /\bsk-[A-Za-z0-9_-]{16,}/g, replace: whole },
  // GitHub tokens.
  { pattern: /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}/g, replace: whole },
  // AWS access key ids.
  { pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, replace: whole },
  // Google API keys.
  { pattern: /\bAIza[0-9A-Za-z_-]{35}/g, replace: whole },
  // Slack tokens.
  { pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, replace: whole },
  // Bearer tokens in headers or commands.
  {
    pattern: /\b(Bearer\s+)(?!\[REDACTED\])[A-Za-z0-9._~+/=-]{16,}/gi,
    replace: (_match, prefix) => `${prefix}${REDACTED}`,
  },
  // Passwords inside URLs: scheme://user:password@host
  {
    pattern:
      /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)(?!\[REDACTED\])[^\s@/]+(@)/gi,
    replace: (_match, before, at) => `${before}${REDACTED}${at}`,
  },
  // Email addresses, for example the git identity in an agent's first turn.
  // git@host is the SSH user for git remotes, not a personal address.
  {
    pattern:
      /\b(?!git@)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g,
    replace: whole,
  },
  // Assignments to secret looking names: API_KEY=..., "password": "...".
  // Pure numbers are kept so settings such as max_tokens: 4096 survive.
  {
    pattern:
      /\b([\w.-]*(?:api[_-]?key|secret|token|password|passwd|access[_-]?key|private[_-]?key|credential)s?)(["']?\s*[:=]\s*)(["']?)(?!\[REDACTED\])(?!\d+\b)([^\s"',;{}]{4,})/gi,
    replace: (_match, name, separator, quote) =>
      `${name}${separator}${quote}${REDACTED}`,
  },
];

/** Redacts secrets in one string and reports how many were replaced. */
export function redactSecrets(text: string): { text: string; count: number } {
  let count = 0;
  let result = text;
  for (const rule of RULES) {
    result = result.replace(rule.pattern, (...args: unknown[]) => {
      count += 1;
      const groups = args.slice(1, -2) as string[];
      return rule.replace(args[0] as string, ...groups);
    });
  }
  return { text: result, count };
}

/** Redacts every string field of a flat record, returning a new record. */
export function redactFields<T extends object>(
  record: T,
): { value: T; count: number } {
  let count = 0;
  const value = { ...record } as Record<string, unknown>;
  for (const [key, field] of Object.entries(value)) {
    if (typeof field !== "string") continue;
    const redacted = redactSecrets(field);
    value[key] = redacted.text;
    count += redacted.count;
  }
  return { value: value as T, count };
}
