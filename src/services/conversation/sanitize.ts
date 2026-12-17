const sensitive = /password|passwd|secret|credential|authorization|cookie|api[_-]?key|token|private[_-]?key|connection[_-]?string/i;
const hidden = /^(?:env(?:ironment)?|instructions|system|developer|reasoning|analysis|thinking|base_instructions|input|session_id|encrypted_content|raw_payload)$/i;
const internal = /BEGIN .*PRIVATE KEY|<\/?(?:environment_context|system|developer|instructions|analysis|thinking|reasoning|permissions|user_instructions)\b|(?:^|\n)\s*(?:system|developer|hidden reasoning|internal instructions|environment variables):|# \[(?:GRAPH CONTEXT|REPORTING|SPEC NOTES)\]|"role"\s*:\s*"(?:system|developer)"|"(?:reasoning|environment|base_instructions|encrypted_content)"\s*:/i;

export function redact(text: string): string {
  text = text.replace(/\x1b\[[0-9;]*m/g, "");
  if (internal.test(text) || /(?:^|\n)\s*(?:export )?[A-Z_]{2,}=/.test(text)) return "[content withheld]";
  return text.replace(/(?:password|passwd|secret|credential|authorization|cookie|api[ _-]?key|token|bearer|connection_string)["'\s]*[:= ]\s*[^\n]*/gi, "[redacted]")
    .replace(/(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ)[\w./+=-]+|\b[\w+.-]+:\/\/[^\s/@]+@|[\w+/=_-]{40,}/g, "[redacted]")
    .replace(/(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)[^\s]+/gi, "[path]");
}

export function clean<T>(value: T): T {
  if (typeof value === "string") return redact(value) as T;
  if (Array.isArray(value)) return value.map(clean) as T;
  if (!value || typeof value !== "object") return value;
  if (("role" in value && hidden.test(String(value.role))) ||
      ("type" in value && hidden.test(String(value.type)))) return "[content withheld]" as T;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !hidden.test(key))
    .map(([key, item]) => [redact(key), sensitive.test(key) ? "[redacted]" : clean(item)])) as T;
}
