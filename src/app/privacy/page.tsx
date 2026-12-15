import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import "../site.css";

const UPDATED = "15 December 2026";
const CONTACT = "hello@trustihost.com";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How TrustiHost collects, uses and protects personal information for hosts, their teams and their guests.",
  alternates: { canonical: "/privacy" },
};

/*
 * DRAFT for a solicitor to check before relying on it. Items in [square brackets] need the business's own details.
 */
export default function PrivacyPolicy() {
  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <main id="main">
        <article className="ed-wrap pv" style={{ maxWidth: 760 }}>
          <h1>Privacy policy</h1>
          <p className="pv-meta">Last updated {UPDATED}</p>

          <p>This policy explains how TrustiHost (&quot;we&quot;, &quot;us&quot;) handles personal information when you use the TrustiHost website, web app and iPhone app. TrustiHost is run by [company name], a company registered in England and Wales (company number [number]), at [registered address]. If you have any questions, email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>

          <h2>Who this covers</h2>
          <ul>
            <li><b>Hosts and property managers</b> who have a TrustiHost account, and the people on their team (admins, cleaners, maintenance staff and landlords they invite).</li>
            <li><b>Guests</b> who stay at a host&apos;s property, message them, book directly or report a problem.</li>
            <li><b>Visitors</b> to our website.</li>
          </ul>
          <p>For your own account, we decide how your information is used (we are the &quot;controller&quot;). For guest information that a host brings in from booking sites or collects through TrustiHost, the host is the controller and we process it on their behalf, following their instructions (we are the &quot;processor&quot;). Guests should contact the host first about their information.</p>

          <h2>What we collect</h2>
          <ul>
            <li><b>Account details:</b> name, email address, phone number, password (stored scrambled, never readable), business name and address, and sign-in codes.</li>
            <li><b>Your listings:</b> addresses, photos, descriptions, house rules, prices, calendars, and notes you add, such as access details.</li>
            <li><b>Bookings and guests:</b> guest names, contact details shared by the booking site, dates, number of guests, prices and payouts, and messages between hosts and guests.</li>
            <li><b>Work records:</b> cleaning and maintenance jobs, checklists, photos, invoices and reports.</li>
            <li><b>Money:</b> bills, expenses and finance figures you add. If you connect a bank account, we receive read-only transaction details (amount, date, payee and reference) for matching bills and rent. We can&apos;t move money.</li>
            <li><b>Payment for TrustiHost:</b> your package and billing history. Card details are handled by Stripe; we never see or store your full card number.</li>
            <li><b>Device and usage information:</b> sign-in sessions, the device you use, and, if you allow it, a token for sending notifications to your phone.</li>
          </ul>

          <h2>How we use it</h2>
          <ul>
            <li>To run the service you signed up for: syncing calendars and bookings, sending messages, arranging cleans and repairs, and producing reports (to perform our contract with you).</li>
            <li>To take payment for your subscription and keep accounts (contract and legal obligation).</li>
            <li>To keep accounts secure, for example with sign-in codes, and to prevent misuse such as false duplicate listings (legitimate interests).</li>
            <li>To send service messages, such as booking alerts and password resets. We don&apos;t send marketing without your consent, and you can opt out at any time.</li>
            <li>To provide optional AI features, such as reply drafts, translations and photo ordering, when you use them.</li>
          </ul>
          <p>We don&apos;t sell personal information, and we don&apos;t use it for advertising or tracking across other apps and websites.</p>

          <h2>Who we share it with</h2>
          <p>We use trusted providers to run TrustiHost. They only use the information to provide their service to us:</p>
          <ul>
            <li><b>Repull</b>: connects your Airbnb, Booking.com, Vrbo and other booking-site accounts.</li>
            <li><b>Stripe</b>: subscription payments.</li>
            <li><b>GoCardless</b>: read-only bank account connection, if you choose to use it.</li>
            <li><b>Anthropic</b>: the AI behind reply drafts, translations, suggestions and photo checks. Anthropic doesn&apos;t use this information to train its models.</li>
            <li><b>Twilio</b> and <b>Meta (WhatsApp)</b>: text messages, calls and WhatsApp messages.</li>
            <li><b>Resend</b>: emails.</li>
            <li><b>Apple</b>: notifications to the iPhone app.</li>
            <li><b>Vercel</b> and <b>Neon</b>: hosting and the database.</li>
            <li><b>postcodes.io</b> and <b>OpenStreetMap</b>: turning addresses into map positions.</li>
            <li><b>Calendly</b>: booking a demo on our website.</li>
          </ul>
          <p>We also share information with the booking sites you connect, with your own team members and landlords as you set up, and with authorities where the law requires it.</p>

          <h2>Where it&apos;s stored</h2>
          <p>Some of our providers store or process information outside the UK, including in the United States and the European Union. Where they do, we rely on UK adequacy regulations or the UK International Data Transfer Agreement or Addendum to protect it.</p>

          <h2>How long we keep it</h2>
          <ul>
            <li>Account and listing information: while your account is open. When you delete your account, it&apos;s removed within 30 days, except for records we must keep by law.</li>
            <li>Invoices and payment records: 6 years, for tax and accounting.</li>
            <li>Bank transactions: only payments that may be bills or rent, for up to 60 days, unless they&apos;re matched to a bill.</li>
            <li>Guest information: as long as the host keeps it in their account.</li>
          </ul>

          <h2>Cookies</h2>
          <p>We only use cookies needed to keep you signed in and keep the service secure. We don&apos;t use advertising cookies. Some of our pages load content from providers such as Calendly and Stripe, which may set their own cookies when you use them.</p>

          <h2>Your rights</h2>
          <p>Under UK data protection law you can ask to see, correct, download or delete your information, object to or limit how we use it, and withdraw consent where we rely on it. You can delete your account at any time in <b>Settings → Delete my account</b>, or email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. We reply within one month.</p>
          <p>If you&apos;re unhappy with how we&apos;ve handled your information, please tell us first. You can also complain to the Information Commissioner&apos;s Office at <a href="https://ico.org.uk" rel="noopener">ico.org.uk</a>.</p>

          <h2>Children</h2>
          <p>TrustiHost is a business service and isn&apos;t meant for anyone under 18.</p>

          <h2>Changes</h2>
          <p>If we make important changes to this policy, we&apos;ll update the date above and tell account holders by email or in the app.</p>

          <p className="pv-meta"><Link href="/">Back to TrustiHost</Link></p>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
