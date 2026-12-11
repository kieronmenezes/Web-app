import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Get Started: Pricing & Sign-Up",
  description: "Choose Starter, Pro or Complete and start managing your short-let and holiday-let properties with TrustiHost. Priced per listing, no setup fee, cancel monthly plans any time.",
  alternates: { canonical: "/signup" },
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
