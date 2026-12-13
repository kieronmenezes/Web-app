"use client";
import { useState } from "react";
import { councilFromName } from "@/lib/council-names";

/** Well-known UK bill providers and the web address their logo comes from. Matched on the supplier's name. */
const KNOWN: [RegExp, string][] = [
  // Energy
  [/octopus/i, "octopus.energy"], [/british\s*gas/i, "britishgas.co.uk"], [/\bedf\b/i, "edfenergy.com"], [/\be\.?\s?on\b|eon\s*next/i, "eonnext.com"],
  [/\bovo\b/i, "ovoenergy.com"], [/scottish\s*power/i, "scottishpower.co.uk"], [/utility\s*warehouse|\buw\b/i, "uw.co.uk"], [/so\s*energy/i, "so.energy"],
  [/shell\s*energy/i, "shellenergy.co.uk"], [/good\s*energy/i, "goodenergy.co.uk"], [/outfox/i, "outfoxthemarket.co.uk"], [/ecotricity/i, "ecotricity.co.uk"],
  [/sse\b/i, "sse.co.uk"], [/calor/i, "calor.co.uk"], [/flogas/i, "flogas.co.uk"], [/npower/i, "npower.com"],
  // Water
  [/thames\s*water/i, "thameswater.co.uk"], [/affinity\s*water/i, "affinitywater.co.uk"], [/severn\s*trent/i, "stwater.co.uk"], [/anglian\s*water/i, "anglianwater.co.uk"],
  [/united\s*utilities/i, "unitedutilities.com"], [/yorkshire\s*water/i, "yorkshirewater.com"], [/southern\s*water/i, "southernwater.co.uk"],
  [/south\s*east\s*water/i, "southeastwater.co.uk"], [/welsh\s*water|dwr\s*cymru/i, "dwrcymru.com"], [/scottish\s*water/i, "scottishwater.co.uk"],
  [/northumbrian\s*water|essex\s*(and|&)\s*suffolk/i, "nwl.co.uk"], [/wessex\s*water/i, "wessexwater.co.uk"], [/south\s*west\s*water/i, "southwestwater.co.uk"],
  [/bristol\s*water/i, "bristolwater.co.uk"], [/portsmouth\s*water/i, "portsmouthwater.co.uk"], [/ses\s*water|sutton\s*(and|&)\s*east/i, "waterplc.com"],
  [/cambridge\s*water/i, "cambridge-water.co.uk"], [/south\s*staffs/i, "south-staffs-water.co.uk"],
  // Broadband, TV, phone
  [/\bbt\b|british\s*telecom/i, "bt.com"], [/\bsky\b/i, "sky.com"], [/virgin\s*media/i, "virginmedia.com"], [/talk\s*talk/i, "talktalk.co.uk"], [/plusnet/i, "plus.net"],
  [/vodafone/i, "vodafone.co.uk"], [/\bee\b/i, "ee.co.uk"], [/hyperoptic/i, "hyperoptic.com"], [/community\s*fibre/i, "communityfibre.co.uk"], [/\bthree\b/i, "three.co.uk"],
  [/\bo2\b/i, "o2.co.uk"], [/giffgaff/i, "giffgaff.com"], [/zen\s*internet/i, "zen.co.uk"], [/tv\s*licen[cs]/i, "tvlicensing.co.uk"], [/netflix/i, "netflix.com"],
  [/spotify/i, "spotify.com"], [/disney\s*\+|disney\s*plus/i, "disneyplus.com"], [/now\s*tv/i, "nowtv.com"], [/starlink/i, "starlink.com"],
  // Insurance and finance
  [/aviva/i, "aviva.co.uk"], [/direct\s*line/i, "directline.com"], [/admiral/i, "admiral.com"], [/\baxa\b/i, "axa.co.uk"], [/\blv\b|liverpool\s*victoria/i, "lv.com"],
  [/hiscox/i, "hiscox.co.uk"], [/superhog/i, "superhog.com"], [/schofields/i, "schofields.ltd.uk"], [/pikl/i, "pikl.com"], [/simply\s*business/i, "simplybusiness.co.uk"],
  [/\bnfu\b/i, "nfumutual.co.uk"], [/zurich/i, "zurich.co.uk"], [/allianz/i, "allianz.co.uk"], [/churchill/i, "churchill.com"], [/legal\s*(and|&)\s*general/i, "legalandgeneral.com"],
  [/nationwide/i, "nationwide.co.uk"], [/barclays/i, "barclays.co.uk"], [/hsbc/i, "hsbc.co.uk"], [/lloyds/i, "lloydsbank.com"], [/natwest/i, "natwest.com"],
  [/santander/i, "santander.co.uk"], [/halifax/i, "halifax.co.uk"], [/monzo/i, "monzo.com"], [/starling/i, "starlingbank.com"], [/\btide\b/i, "tide.co"],
  [/american\s*express|amex/i, "americanexpress.com"], [/hmrc/i, "gov.uk"], [/\bdvla\b/i, "gov.uk"],
  // Software and hosting
  [/xero/i, "xero.com"], [/quick\s*books|intuit/i, "quickbooks.intuit.com"], [/airbnb/i, "airbnb.co.uk"], [/booking\.com/i, "booking.com"], [/vrbo/i, "vrbo.com"],
  [/expedia/i, "expedia.co.uk"], [/pricelabs/i, "pricelabs.co"], [/beyond\s*pricing/i, "beyondpricing.com"], [/wheelhouse/i, "usewheelhouse.com"],
  [/hostaway/i, "hostaway.com"], [/guesty/i, "guesty.com"], [/lodgify/i, "lodgify.com"], [/smoobu/i, "smoobu.com"], [/hospitable/i, "hospitable.com"],
  [/uplisting/i, "uplisting.io"], [/beds24/i, "beds24.com"], [/turno|turnover\s*bnb/i, "turno.com"], [/breezeway/i, "breezeway.io"], [/minut/i, "minut.com"],
  [/nuki/i, "nuki.io"], [/igloo\s*home/i, "igloohome.co"], [/\bring\b/i, "ring.com"], [/google/i, "google.com"], [/microsoft/i, "microsoft.com"],
  [/apple/i, "apple.com"], [/amazon/i, "amazon.co.uk"], [/canva/i, "canva.com"], [/dropbox/i, "dropbox.com"], [/zoom/i, "zoom.us"], [/slack/i, "slack.com"],
  [/twilio/i, "twilio.com"], [/vercel/i, "vercel.com"], [/github/i, "github.com"], [/openai|chatgpt/i, "openai.com"], [/anthropic|claude/i, "anthropic.com"],
  [/stripe/i, "stripe.com"], [/gocardless/i, "gocardless.com"], [/paypal/i, "paypal.com"], [/trustihost/i, "trustihost.com"],
  // Waste and services
  [/biffa/i, "biffa.co.uk"], [/veolia/i, "veolia.co.uk"], [/suez/i, "suez.co.uk"], [/rentokil/i, "rentokil.co.uk"], [/\bhomeserve/i, "homeserve.com"],
];

export function brandFor(name: string, reported?: string | null): string {
  if (reported) return reported;
  for (const [re, domain] of KNOWN) if (re.test(name)) return domain;
  return councilFromName(name); // "Westminster City Council" → its own logo
}

const initials = (s: string) => (s.match(/[A-Za-z0-9]+/g) ?? ["?"]).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const hue = (s: string) => { let h = 0; for (const c of s.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/** The provider's logo when we know their web address; otherwise a coloured tile with their initials. */
export default function BrandLogo({ name, domain, size = 34, className = "" }: { name: string; domain?: string | null; size?: number; className?: string }) {
  const d = brandFor(name, domain);
  // 0: the usual logo service. 1: the site's own icon, fetched by TrustiHost (council sites often only give the service a
  // tiny icon). 2: initials.
  const [stage, setStage] = useState<{ d: string; n: number }>({ d: "", n: 0 });
  const n = stage.d === d ? stage.n : 0;
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.28), "--h": hue(name || "?") } as React.CSSProperties;
  if (d && n < 2) {
    const next = () => setStage({ d, n: n + 1 });
    const src = n === 0 ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=128` : `/api/logo?d=${encodeURIComponent(d)}`;
    return (
      <span className={`brand-logo img ${className}`} style={style} title={name}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={src} src={src} alt="" width={size} height={size} loading="lazy"
          onError={next} onLoad={(e) => { if (n === 0 && (e.currentTarget.naturalWidth || 0) <= 16) next(); }} />
      </span>
    );
  }
  return <span className={`brand-logo ${className}`} style={{ ...style, fontSize: Math.max(10, Math.round(size * 0.36)) }} title={name}>{initials(name || "?")}</span>;
}
