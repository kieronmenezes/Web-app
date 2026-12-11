import Link from "next/link";
import { pieces, type Block } from "@/lib/blog";

/** A line of blog text with **bold** and [links](/path). */
export function Line({ text }: { text: string }) {
  return <>{pieces(text).map((p, i) => p.b ? <strong key={i}>{p.t}</strong>
    : p.href ? (p.href.startsWith("/") ? <Link key={i} href={p.href}>{p.t}</Link> : <a key={i} href={p.href}>{p.t}</a>)
    : <span key={i}>{p.t}</span>)}</>;
}

export function BlogBody({ body }: { body: Block[] }) {
  return <>{body.map((b, i) => {
    if ("h2" in b) return <h2 key={i}>{b.h2}</h2>;
    if ("h3" in b) return <h3 key={i}>{b.h3}</h3>;
    if ("p" in b) return <p key={i}><Line text={b.p} /></p>;
    if ("ul" in b) return <ul key={i}>{b.ul.map((t, j) => <li key={j}><Line text={t} /></li>)}</ul>;
    if ("ol" in b) return <ol key={i}>{b.ol.map((t, j) => <li key={j}><Line text={t} /></li>)}</ol>;
    if ("tip" in b) return <aside key={i} className="bl-tip"><Line text={b.tip} /></aside>;
    return (
      <figure key={i} className="bl-table">
        <div className="bl-table-scroll">
          <table>
            <thead><tr>{b.table.head.map((h, j) => <th key={j}>{h}</th>)}</tr></thead>
            <tbody>{b.table.rows.map((r, j) => <tr key={j}>{r.map((c, k) => k === 0 ? <th key={k} scope="row">{c}</th> : <td key={k}><Line text={c} /></td>)}</tr>)}</tbody>
          </table>
        </div>
        {b.table.note && <figcaption>{b.table.note}</figcaption>}
      </figure>
    );
  })}</>;
}
