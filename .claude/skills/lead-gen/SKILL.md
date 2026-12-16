---
name: lead-gen
description: Run TrustiHost's lead generation team, which finds UK short-let businesses using competitors (Hostaway, Guesty, Lodgify, Smoobu and others), scores them, and drafts compliant outreach or inbound content for a person to approve. Use for /lead-gen, "find new leads", "win customers from Hostaway", "run the lead gen team".
---

# Lead gen team

The team, in `.claude/agents/`:

| Agent | Job |
|---|---|
| `competitor-analyst` | Sourced, dated competitor profiles in `docs/sales/competitors/` |
| `prospect-researcher` | Finds segment A businesses and their current tool, and adds them to `sales/leads/leads.csv` |
| `lead-qualifier` | Scores and tiers leads, checks legal form, sets the lawful channel |
| `outreach-writer` | Drafts email sequences and LinkedIn notes for qualified ltd, LLP and PLC leads |
| `community-scout` | Segment B (individual hosts): where they gather, complaints, content and partner drafts |
| `compliance-checker` | Final check of every draft before a person sends it |

All rules live in `docs/sales/playbook.md`.

## Read the request

Arguments are free text, for example `/lead-gen 15 property managers in Cornwall and Devon using Hostaway`, `/lead-gen small hosts on Smoobu`, `/lead-gen refresh competitors`. Work out:

- **Community:** most of the audience is in the Samuel Leeds community. "Samuel Leeds", "SA operators", "rent to SA" or "students" means: target that community and tag leads with that source.
- **Segment:** A (property managers, the default) or B (individual hosts: "small hosts", "individual", "1–5 listings").
- **Region, competitor and count** (default: whole UK, any competitor, 10).
- **Mode:** `full` (the default), `refresh competitors`, `research only`, `write outreach`, or `check drafts`.

## Run it

Use the Agent tool with each agent's name as `subagent_type`. Give each agent the parsed brief in its prompt.

**Segment A, full run:**
1. If the target competitor has no profile in `docs/sales/competitors/` or it is over 30 days old, run `competitor-analyst` for that competitor first. Otherwise skip this step.
2. `prospect-researcher` with region, competitor and count.
3. `lead-qualifier` on the new rows.
4. `outreach-writer` for tier A and B leads whose `next_step` is `email`.
5. `compliance-checker` on the new drafts.

**Segment B, full run:**
1. `competitor-analyst` if needed (as above).
2. `community-scout`.
3. `compliance-checker` on the community drafts.

Agents in one step depend on the previous step, so run them in order. Separate competitors can be profiled in parallel.

## Hand over to the Owner Portal

Leads live on the Owner Portal's **Leads** tab. Build `sales/leads/import.json` (every new or changed lead from this run, with its drafts and compliance results), then:
- If `LEADS_API_URL` and `LEADS_API_TOKEN` are set: `curl -sS -X POST "$LEADS_API_URL" -H "Authorization: Bearer $LEADS_API_TOKEN" -H "Content-Type: application/json" --data @sales/leads/import.json` and report the added, updated and skipped counts it returns.
- Otherwise tell the user to open Owner Portal → Leads → **Import** and choose `sales/leads/import.json` (download it from the session first).

## Finish

Tell the user, briefly:
- Leads found, by tier, and the 3 best with one line each.
- Drafts that passed, were edited or were blocked, and where they are (`sales/leads/drafts/`).
- For segment B, the top channels and assets drafted.
- That **nothing was sent**: a person reviews and sends each message.
- Whether the leads reached the Owner Portal, or that they still need importing.

Commit the competitor profiles and inbound content (`docs/sales/`). Never commit `sales/leads/`.
