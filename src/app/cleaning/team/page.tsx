"use client";
import { useRouter } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import CleaningTeam from "../CleaningTeam";

export default function CleaningTeamPage() {
  const router = useRouter();
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl">
    {me.is_admin && !me.cleaning_only ? <CleaningTeam me={me} onClose={() => router.push("/cleaning")} /> : <p className="callout">Only admins can manage the cleaning team.</p>}
  </div></main>}</StaffGate>;
}
