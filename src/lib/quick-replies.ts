/**
 * One-tap replies in the team inbox. They're sent like any message, so the guest gets them in their own language.
 * Grouped by where the job is; change the wording here.
 */
export const QUICK_REPLIES: { when: "any" | "waiting" | "active" | "closing"; text: string; label: string }[] = [
  { when: "waiting", label: "Looking into it", text: "Thanks for letting us know. We're looking into this now and will update you shortly." },
  { when: "waiting", label: "Ask for a photo", text: "Could you send us a photo or a short video of the problem? It helps us bring the right parts." },
  { when: "waiting", label: "OK to come in?", text: "Is it OK for a technician to come in while you're out? If so, what time suits you best?" },
  { when: "active", label: "On the way", text: "A technician is on the way and should be with you in about 30 minutes." },
  { when: "active", label: "Arriving tomorrow", text: "We've booked a technician for tomorrow morning. We'll message you when they're on the way." },
  { when: "active", label: "Ordered a part", text: "We've ordered the part needed and will fix it as soon as it arrives. Sorry for the trouble." },
  { when: "any", label: "Sorry", text: "Sorry about this, and thank you for your patience." },
  { when: "closing", label: "Is it working now?", text: "We think this is sorted now. Could you check it's working and let us know?" },
];
