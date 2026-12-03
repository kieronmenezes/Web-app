"use client";
export default function PrintButton() {
  return <button className="ios-btn" onClick={() => window.print()}>Download PDF / Print</button>;
}
