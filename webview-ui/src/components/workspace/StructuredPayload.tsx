import { Fragment } from "react";
import { Markdown } from "../Markdown";

export function StructuredPayload({ value }: { value: unknown }) {
  if (value === null || typeof value !== "object") return <Value value={value} />;
  return <div className="attempt-payload">
    <Value value={value} />
    <details>
      <summary>View raw JSON</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  </div>;
}

function Value({ value }: { value: unknown }) {
  if (typeof value === "string") return <Markdown inert content={value} className="step-markdown" />;
  if (value === null || typeof value !== "object") return <>{String(value)}</>;
  if (Array.isArray(value)) {
    return value.length
      ? <ul>{value.map((item, index) => <li key={index}><Value value={item} /></li>)}</ul>
      : <span className="muted">No items</span>;
  }

  const fields = Object.entries(value);
  if (!fields.length) return <span className="muted">No fields</span>;
  const prose = ["reported_output", "message", "description", "text", "summary"]
    .map(name => fields.find(([key, item]) => key === name && typeof item === "string" && item.trim()))
    .filter(field => field !== undefined);
  const rest = fields.filter(field => !prose.includes(field));
  return <>
    {prose.map(([key, item]) => <Value key={key} value={item} />)}
    {!!rest.length && <dl>{rest.map(([key, item]) => <Fragment key={key}>
      <dt>{key}</dt>
      <dd><Value value={item} /></dd>
    </Fragment>)}</dl>}
  </>;
}
