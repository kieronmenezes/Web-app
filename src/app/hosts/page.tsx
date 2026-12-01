import { redirect } from "next/navigation";

/** The old pricing page now lives on the home page. */
export default function Hosts() {
  redirect("/#pricing");
}
