"use client";
import StaffGate from "@/components/StaffGate";
import MyProfile from "@/app/connect/profile";

export default function ProfilePage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios hc-page">{me.is_admin && !me.cleaning_only ? <MyProfile />
    : <section className="ios-card"><h1>Your profile</h1><p className="muted">Only admins can change your business profile. Ask an admin on your team.</p></section>}</div></main>}</StaffGate>;
}
