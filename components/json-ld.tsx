// components/json-ld.tsx

/**
 * JSON for an inline <script> element. JSON.stringify alone lets a string such as
 * "</script><script>..." (a guide title, a description) close the element and run as HTML, so
 * <, > and & are written as \u003c, \u003e, \u0026, and U+2028/U+2029 (line terminators in older
 * JavaScript parsers) as \u2028/\u2029. JSON.parse gives back the same data.
 */
export function safeJson(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function JsonLd({ data }: { data: object | object[] }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJson(data) }}
    />
  );
}
