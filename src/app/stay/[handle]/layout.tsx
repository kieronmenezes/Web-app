import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { colourHex, siteLogoUrl, styleOf } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import "../stay.css";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const site = await liveSite((await params).handle);
  if (!site) return { title: "Not found" };
  return { title: { default: site.settings.name, template: `%s · ${site.settings.name}` }, description: site.settings.intro || site.settings.headline, manifest: null };
}

export default async function SiteLayout({ params, children }: P & { children: React.ReactNode }) {
  const { handle } = await params;
  const site = await liveSite(handle);
  if (!site) notFound();
  const st = styleOf(site.settings.style), brand = colourHex(site.settings.colour);
  const base = `/stay/${site.handle}`;
  const s = site.settings;
  return (
    <div className={`st st-${st.v}`} style={{ ["--brand" as string]: brand, ["--hfont" as string]: st.heading, ["--bfont" as string]: st.body }}>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${st.font}&display=swap`} />
      {site.preview && <div className="st-preview">Preview: only you can see this. Switch your website on in Booking website to open it to guests.</div>}
      <header className="st-top">
        <Link href={base} className="st-brand">
          {site.has_logo && <img src={siteLogoUrl(site.handle, site.logo_v)} alt="" />}
          <span>{s.name}</span>
        </Link>
        <nav>
          <Link href={`${base}#homes`}>Homes</Link>
          {s.about && <Link href={`${base}#about`}>About</Link>}
          <Link href={`${base}#contact`}>Contact</Link>
        </nav>
      </header>
      {children}
      <footer className="st-foot" id="contact">
        <div className="st-wrap st-foot-in">
          <div>
            <h2>{s.name}</h2>
            <p>Book direct with the host for the best price.</p>
          </div>
          <ul>
            {s.phone && <li><a href={`tel:${s.phone.replace(/[^+0-9]/g, "")}`}>{s.phone}</a></li>}
            {s.email && <li><a href={`mailto:${s.email}`}>{s.email}</a></li>}
            {s.whatsapp && <li><a href={`https://wa.me/${s.whatsapp.replace(/[^0-9]/g, "")}`} rel="noopener noreferrer" target="_blank">WhatsApp</a></li>}
            {s.instagram && <li><a href={`https://instagram.com/${s.instagram}`} rel="noopener noreferrer" target="_blank">@{s.instagram}</a></li>}
          </ul>
        </div>
        <p className="st-powered">Booking website by <a href="/" target="_blank" rel="noopener">TrustiHost</a></p>
      </footer>
    </div>
  );
}
