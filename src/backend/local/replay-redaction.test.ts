import { describe, expect, test } from "bun:test";
import { REDACTED, redactFields, redactSecrets } from "./replay-redaction";

const cases: Array<[string, string, string]> = [
  [
    "provider key",
    "key is sk-proj-AbCdEf1234567890XyZ done",
    `key is ${REDACTED} done`,
  ],
  ["anthropic key", "sk-ant-api03-AAAAAAAAAAAAAAAAAAAA", REDACTED],
  ["github token", "ghp_abcdefghijklmnopqrstuvwxyz0123456789", REDACTED],
  ["aws key id", "AKIAABCDEFGHIJKLMNOP", REDACTED],
  [
    "bearer header",
    "curl -H 'Authorization: Bearer abcdefghijklmnop.qrstuv'",
    `curl -H 'Authorization: Bearer ${REDACTED}'`,
  ],
  [
    "env assignment",
    "export DATABASE_PASSWORD=hunter2hunter2",
    `export DATABASE_PASSWORD=${REDACTED}`,
  ],
  ["json field", '{"api_key": "abc123def456"}', `{"api_key": "${REDACTED}"}`],
  [
    "url credentials",
    "postgres://admin:s3cretpw@db.example.com/app",
    `postgres://admin:${REDACTED}@db.example.com/app`,
  ],
  [
    "email address",
    "git config user.email aswanth.jk@example.edu",
    `git config user.email ${REDACTED}`,
  ],
  [
    "private key block",
    "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----",
    REDACTED,
  ],
];

describe("redactSecrets", () => {
  for (const [name, input, expected] of cases) {
    test(`redacts a ${name}`, () => {
      const result = redactSecrets(input);
      expect(result.text).toBe(expected);
      expect(result.count).toBeGreaterThan(0);
    });
  }

  test("keeps ordinary text and numeric settings untouched", () => {
    for (const text of [
      "list the files in src",
      "max_tokens: 4096",
      "context_tokens=120000",
      "Task stopped: input token limit reached (2,000,000 tokens used).",
      "raise taskBudgets.maxInputTokens in ~/.letta/settings.json",
      "git clone git@github.com:Ash-bytes11/SENG_691_PROJ.git",
    ]) {
      expect(redactSecrets(text)).toEqual({ text, count: 0 });
    }
  });

  test("an env line with a provider key counts as one secret", () => {
    const result = redactSecrets(
      "export OPENAI_API_KEY=sk-AbCdEf1234567890XyZ",
    );
    expect(result.text).toBe(`export OPENAI_API_KEY=${REDACTED}`);
    expect(result.count).toBe(1);
  });

  test("is idempotent", () => {
    const once = redactSecrets("token=abcdef123456").text;
    expect(redactSecrets(once)).toEqual({ text: once, count: 0 });
  });
});

describe("redactFields", () => {
  test("redacts string fields only and leaves the input unchanged", () => {
    const event = {
      kind: "tool_call",
      arguments: '{"command":"echo sk-AbCdEf1234567890XyZ"}',
      used: 4,
    };
    const { value, count } = redactFields(event);
    expect(value.arguments).toBe(`{"command":"echo ${REDACTED}"}`);
    expect(value.used).toBe(4);
    expect(count).toBe(1);
    expect(event.arguments).toContain("sk-AbCdEf");
  });
});
