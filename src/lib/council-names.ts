/** Matching a bill to its local council by name. No server code, so the Bills page can use it too. */

/** A bill paid to a local council: council tax, business rates, or a supplier that is a council. */
export function isCouncilBill(service: string, supplier: string): boolean {
  return /council|business\s*rates/i.test(service) || /\b(council|borough|local\s*authority)\b/i.test(supplier);
}

/** Councils whose web address isn't simply their name. Matched on the name on the bill. */
const KNOWN: [RegExp, string][] = [
  [/barking|dagenham/i, "lbbd.gov.uk"], [/hammersmith|fulham/i, "lbhf.gov.uk"], [/kensington|chelsea/i, "rbkc.gov.uk"],
  [/greenwich/i, "royalgreenwich.gov.uk"], [/city\s+of\s+london|corporation\s+of\s+london/i, "cityoflondon.gov.uk"],
  [/tower\s*hamlets/i, "towerhamlets.gov.uk"], [/waltham\s*forest/i, "walthamforest.gov.uk"], [/kingston/i, "kingston.gov.uk"],
  [/richmond/i, "richmond.gov.uk"], [/brighton|hove/i, "brighton-hove.gov.uk"], [/bath|north\s*east\s*somerset/i, "bathnes.gov.uk"],
  [/bournemouth|christchurch|poole|\bbcp\b/i, "bcpcouncil.gov.uk"], [/nottingham\s*city|^nottingham$/i, "nottinghamcity.gov.uk"],
  [/belfast/i, "belfastcity.gov.uk"], [/city\s+of\s+edinburgh|^edinburgh/i, "edinburgh.gov.uk"],
  [/newcastle\s+upon\s+tyne|^newcastle$/i, "newcastle.gov.uk"],
];

/** "Westminster City Council" → "westminster", "London Borough of Camden" → "camden". */
function slugOf(name: string): string {
  return name.toLowerCase()
    .replace(/\b(london|royal)\s+borough\s+of\b|\bborough\s+of\b|\bcity\s+of\b|\bcouncil\s+tax\b|\bbusiness\s+rates\b/g, " ")
    .replace(/\b(metropolitan\s+)?(city|borough|district|county|town|parish|unitary)?\s*council\b|\bcouncil\b|\blocal\s+authority\b/g, " ")
    .replace(/&|\band\b/g, " ").replace(/[^a-z\s-]/g, " ").trim().split(/\s+/).filter(Boolean).join("");
}

/** The council's web address from the name on the bill, or "" when the name doesn't say which council. */
export function councilFromName(name: string): string {
  const n = name.trim();
  if (!n) return "";
  for (const [re, domain] of KNOWN) if (re.test(n)) return domain;
  if (!/\b(council|borough|local\s*authority)\b/i.test(n)) return "";
  const slug = slugOf(n);
  return slug.length >= 3 && slug.length <= 40 ? `${slug}.gov.uk` : "";
}
