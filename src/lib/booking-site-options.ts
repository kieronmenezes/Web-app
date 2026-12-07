/** The colours and font styles hosts can pick for their booking website (shared by the website and the settings page). */
export const COLOURS: { v: string; l: string; hex: string }[] = [
  { v: "forest", l: "Forest", hex: "#1f5135" }, { v: "ocean", l: "Ocean", hex: "#1d4f7a" }, { v: "teal", l: "Teal", hex: "#11706b" },
  { v: "coral", l: "Coral", hex: "#b4472f" }, { v: "berry", l: "Berry", hex: "#8a2a54" }, { v: "plum", l: "Plum", hex: "#5a3a7a" },
  { v: "sand", l: "Sand", hex: "#8a6a2e" }, { v: "charcoal", l: "Charcoal", hex: "#2b2f36" },
];
export const STYLES: { v: string; l: string; d: string; heading: string; body: string; font: string }[] = [
  { v: "classic", l: "Classic", d: "Elegant serif headings", heading: "'Playfair Display', Georgia, serif", body: "'Lato', system-ui, sans-serif", font: "family=Playfair+Display:wght@600;700&family=Lato:wght@400;700" },
  { v: "modern", l: "Modern", d: "Clean and simple", heading: "'Inter', system-ui, sans-serif", body: "'Inter', system-ui, sans-serif", font: "family=Inter:wght@400;600;700;800" },
  { v: "friendly", l: "Friendly", d: "Soft and rounded", heading: "'Nunito', system-ui, sans-serif", body: "'Nunito', system-ui, sans-serif", font: "family=Nunito:wght@400;700;800" },
];

