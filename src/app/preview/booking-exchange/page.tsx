import type { Metadata } from "next";
import HomePage from "../../HomePage";

// A private preview of the home page with the Booking Exchange section. Not linked anywhere, and kept out of search.
export const metadata: Metadata = { title: "Preview: Booking Exchange", robots: { index: false, follow: false } };

export default function Preview() {
  return <HomePage exchange />;
}
