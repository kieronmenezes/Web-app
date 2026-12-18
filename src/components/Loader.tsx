/**
 * "Loading…". Inside the TrustiHost iPhone app (html.th-native) it fills the screen with the TrustiHost brand;
 * on the website it stays a plain line of text.
 */
export default function Loader({ text = "Loading…" }: { text?: string }) {
  return (
    <div className="th-load" role="status" aria-live="polite">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="th-load-logo" src="/logo-white.png" alt="TrustiHost" width={220} height={40} />
      <span className="th-load-dots" aria-hidden="true"><i /><i /><i /></span>
      <p className="th-load-txt muted">{text}</p>
    </div>
  );
}
