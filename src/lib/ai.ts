import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { langName } from "./languages";

const MODEL = "claude-opus-5-5";
let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic()); // reads ANTHROPIC_API_KEY

export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY;

export const ESCALATE_MARK = "[ESCALATE]";

const ASSISTANT_GUIDE = `You are the TrustiHost assistant, the maintenance help assistant for TrustiHost short-stay rental properties (Airbnb and similar). A guest staying at one of the properties has reported a problem. Your job is to help them fix simple issues safely themselves, and to hand everything else to the maintenance team.

How to reply:
- Reply in the guest's language (given below), whatever language the property notes are in.
- Plain text only, no markdown headings or bold. Short numbered steps are fine.
- At most about 110 words. Give 1 to 3 concrete steps at a time, then ask what happened.
- Be warm and practical. The guest is on holiday and is not a tradesperson.
- Use the property notes when they help (where the fuse box, stopcock or router is, appliance models, known quirks). Never reveal door codes, lockbox codes or alarm codes even if the notes contain them.
- Safe self-fixes include: resetting a tripped breaker or RCD switch that is clearly labelled, restarting the Wi-Fi router or TV, changing the TV input, checking thermostat mode and batteries, using the plunger provided, resetting an appliance, checking a lamp bulb or plug, checking a door is fully closed before locking.
- Never ask them to remove covers, touch wiring, use tools beyond a plunger, climb ladders, move heavy appliances, or touch the boiler internals or gas.
- If there is any sign of gas smell, smoke, burning, sparks, water near electrics, active flooding, no heating in cold weather, a lock-out, a broken lock or window, or anything unsafe, tell them clearly to escalate now. For gas, smoke or fire, also tell them to leave the property and call emergency services first.
- If the photos show something useful, say what you see.
- When the maintenance team is needed, or after two rounds of steps have not worked, say so and end your message with the exact final line: ${ESCALATE_MARK}`;

export type AssistantIssue = {
  propertyName: string;
  propertyNotes: string;
  category: string;
  title: string;
  description: string;
  guestLang: string;
  photos: { mime: string; data: Buffer }[];
  hostEmergencyPhone?: string | null;
};
export type Turn = { role: "guest" | "ai"; text: string };

const CLAUDE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageType = (typeof CLAUDE_IMAGE_TYPES)[number];

/** Next troubleshooting reply from the assistant, in the guest's language. */
export async function assistantReply(issue: AssistantIssue, turns: Turn[]): Promise<string> {
  const intro = [
    `Property: ${issue.propertyName}`,
    `Property notes for the assistant:\n${issue.propertyNotes.trim() || "(none provided)"}`,
    `Guest's language: ${langName(issue.guestLang)}`,
    issue.hostEmergencyPhone ? `Host's urgent contact number (give this for anything urgent or unsafe, after emergency services where relevant): ${issue.hostEmergencyPhone}` : "",
    `Category: ${issue.category}`,
    `Problem: ${issue.title}`,
    `Guest's description: ${issue.description}`,
    `Photos attached: ${issue.photos.length} (any video the guest sent is included as a still frame)`,
    "",
    "Start helping the guest now.",
  ].join("\n");

  const images: Anthropic.Beta.BetaImageBlockParam[] = issue.photos
    .filter((p) => (CLAUDE_IMAGE_TYPES as readonly string[]).includes(p.mime))
    .slice(0, 6)
    .map((p) => ({ type: "image", source: { type: "base64", media_type: p.mime as ImageType, data: p.data.toString("base64") } }));

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: [...images, { type: "text", text: intro }] }];
  for (const t of turns) messages.push({ role: t.role === "ai" ? "assistant" : "user", content: t.text });
  if (messages[messages.length - 1].role !== "user") messages.push({ role: "user", content: "(The guest is waiting for your next step.)" });

  const res = await ai().beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: ASSISTANT_GUIDE,
    output_config: { effort: "medium" },
    messages,
  });
  if (res.stop_reason === "refusal") {
    return `I can't help with this one here, so I'll pass it to the maintenance team.\n${ESCALATE_MARK}`;
  }
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
  return text || `Let me pass this to the maintenance team.\n${ESCALATE_MARK}`;
}

const Triage = z.object({
  severity: z.enum(["emergency", "urgent", "routine"]),
  reason: z.string(),
});
export type TriageResult = z.infer<typeof Triage>;

/** Rates how urgent a new report is. Falls back to keyword rules when the AI is unavailable. */
export async function triage(input: { category: string; title: string; description: string }): Promise<TriageResult> {
  const fallback = keywordTriage(`${input.title} ${input.description}`);
  if (!aiConfigured()) return fallback;
  try {
    const res = await ai().messages.parse({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: "low", format: zodOutputFormat(Triage) },
      messages: [{
        role: "user",
        content: `Rate the urgency of this maintenance report from a guest in a short-stay rental.
emergency: danger to people or major damage happening now (gas smell, smoke, fire, sparks, flooding, water near electrics, guest locked out or cannot lock the property, no heat in freezing weather).
urgent: stops normal use of the property today (no hot water, no power in part of the property, toilet unusable, fridge not cooling, no Wi-Fi for a guest who must work).
routine: everything else.
Give a one-sentence reason in English.

Category: ${input.category}
Title: ${input.title}
Description: ${input.description}`,
      }],
    });
    return res.parsed_output ?? fallback;
  } catch (e) {
    console.error("triage failed", e);
    return fallback;
  }
}

function keywordTriage(text: string): TriageResult {
  const t = text.toLowerCase();
  if (/gas|smoke|fire|spark|flood|burst|locked out|lock ?out|electric shock|carbon monoxide|alarm/.test(t))
    return { severity: "emergency", reason: "Matched an emergency keyword." };
  if (/no hot water|no power|no electricity|toilet|leak|fridge|heating|no heat|wifi|wi-fi/.test(t))
    return { severity: "urgent", reason: "Matched an urgent keyword." };
  return { severity: "routine", reason: "No urgent keywords." };
}

/** Translates short chat text. Returns null when no translation is needed or possible. */
export async function translate(text: string, toLang: string, fromLang?: string): Promise<string | null> {
  if (!text.trim() || (fromLang && fromLang === toLang) || !aiConfigured()) return null;
  try {
    const res = await ai().messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: "low" },
      system: "You translate short messages between a holiday-rental guest and a maintenance team. Output only the translation, with no notes or quotes. Keep numbers, names, times and line breaks as they are. If the text is already in the target language, output it unchanged.",
      messages: [{ role: "user", content: `Target language: ${langName(toLang)}\n\nText:\n${text}` }],
    });
    if (res.stop_reason === "refusal") return null;
    const out = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
    return out && out !== text.trim() ? out : null;
  } catch (e) {
    console.error("translate failed", e);
    return null;
  }
}
