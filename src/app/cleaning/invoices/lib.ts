"use client";
import type { PaperInvoice, PaperSender } from "@/components/InvoicePaper";

export type Status = "draft" | "sent" | "paid" | "cancelled";
export type Line = { d: string; q: number; p: number; clean_id?: string | null };
export type Invoice = PaperInvoice & { id: string; as: string; status: Status; host: string; cleaner: string; business?: string | null; overdue: boolean; sent_at: string | null; paid_note: string | null; items?: Line[]; card?: boolean; paid_by_card?: boolean };
export type Profile = PaperSender & { tax_rate: number; rate: number; terms: number; prefix: string; currency: string; next_no: number };
export type Unbilled = { id: string; property: string; day: string };

export const STATUS: Record<Status, string> = { draft: "Draft", sent: "Waiting to be paid", paid: "Paid", cancelled: "Cancelled" };

/** "45", "45.5", "£45.50" → 4550 pence. */
export function pence(v: string): number | null {
  const t = v.replace(/[£$€,\s]/g, "");
  if (!t) return 0;
  if (!/^-?\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export const pounds = (p: number) => (p / 100).toFixed(2);
export const shortDay = (d: string) => new Date(d.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Adds up amounts that may be in different currencies: "£420.00 + €80.00". */
export function sumText(list: { total: number; currency: string }[]) {
  const by = new Map<string, number>();
  for (const i of list) by.set(i.currency, (by.get(i.currency) ?? 0) + i.total);
  if (!by.size) return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(0);
  return [...by].map(([c, n]) => new Intl.NumberFormat("en-GB", { style: "currency", currency: c }).format(n / 100)).join(" + ");
}

/** Shrinks a logo so it's small enough to keep with each invoice. PNGs stay PNG (to keep see-through backgrounds). */
export function logoDataUrl(file: File, max = 520): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif|heic|heif)$/.test(file.type) && !/\.(png|jpe?g|webp|heic)$/i.test(file.name)) { reject(new Error("Choose a PNG or JPEG image for your logo.")); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
      const g = c.getContext("2d")!;
      const png = file.type === "image/png" || file.type === "image/webp" || file.type === "image/gif";
      if (!png) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      let out = c.toDataURL(png ? "image/png" : "image/jpeg", 0.9);
      if (out.length > 440_000) {
        const w = document.createElement("canvas"); w.width = c.width; w.height = c.height;
        const h = w.getContext("2d")!; h.fillStyle = "#fff"; h.fillRect(0, 0, w.width, w.height); h.drawImage(c, 0, 0);
        out = w.toDataURL("image/jpeg", 0.82);
      }
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That image couldn't be opened. Try a PNG or JPEG.")); };
    img.src = url;
  });
}
