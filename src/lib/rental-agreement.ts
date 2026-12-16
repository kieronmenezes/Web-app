/**
 * The short-let rental agreement guests sign when they book on a host's website.
 * Hosts can write their own (Booking website → Payments & agreement); words in {curly brackets} are filled in
 * for each booking. The filled-in text is saved with the booking when the guest signs, so later edits don't change it.
 */

export const AGREEMENT_FIELDS: [string, string][] = [
  ["host", "Your business name"], ["guest_name", "Guest's full name"], ["guest_address", "Guest's home address"],
  ["guest_email", "Guest's email"], ["guest_phone", "Guest's phone"], ["property", "Listing name"], ["property_address", "Listing address"],
  ["check_in", "Check-in date"], ["check_out", "Check-out date"], ["check_in_time", "Check-in time"], ["check_out_time", "Check-out time"],
  ["nights", "Number of nights"], ["guests", "Number of guests"], ["total", "Total price"], ["deposit", "Damage deposit"],
  ["cancellation", "Cancellation policy"], ["house_rules", "House rules"], ["date", "Today's date"], ["ref", "Booking reference"],
];

export const DEFAULT_AGREEMENT = `SHORT-TERM RENTAL AGREEMENT

This agreement is between {host} ("the Host") and {guest_name} of {guest_address} ("the Guest") for a short holiday stay at {property}, {property_address} ("the Property").

1. The stay
The Guest may stay at the Property from {check_in} (check-in from {check_in_time}) to {check_out} (check-out by {check_out_time}): {nights} nights for {guests} guests. Only the guests named in the booking may stay overnight. This is a holiday let: it does not create a tenancy and the Guest has no right to stay after the check-out date.

2. Price and payment
The total price is {total}. The booking is confirmed once payment (or the agreed deposit) has been received. Any balance must be paid by the date shown on the booking page.

3. Damage deposit
{deposit}

4. Cancellation
{cancellation}

5. House rules
The Guest agrees to follow the house rules:
{house_rules}

6. Looking after the Property
The Guest will keep the Property clean and tidy, report any damage or breakage straight away, and leave the Property in the same condition as on arrival. The Guest is responsible for the cost of any damage caused by the Guest or their visitors beyond normal wear and tear, and for any extra cleaning needed.

7. Behaviour and neighbours
No parties, events or loud noise. The Guest will respect the neighbours and the building. Smoking and pets are only allowed if the house rules say so. The Host may end the stay without a refund if these rules are seriously broken.

8. Access
The Host or their team may enter the Property during the stay for urgent repairs or emergencies, and at other times with notice.

9. Liability
The Host is not responsible for loss of or damage to the Guest's belongings, or for interruptions to utilities, Wi-Fi or services outside the Host's control, but will do their best to fix any problem quickly.

10. Data
The Guest's details are used only to manage this booking and to meet legal requirements.

Booking reference: {ref}
Agreed on {date}.`;

export type AgreementFacts = Record<string, string>;

/** Fills in the {fields}. Unknown fields are left as they are; known fields with no value become "not given". */
export function fillAgreement(template: string, facts: AgreementFacts) {
  const known = new Set(AGREEMENT_FIELDS.map(([k]) => k));
  return (template.trim() || DEFAULT_AGREEMENT).replace(/\{([a-z_]+)\}/g, (m, k: string) => (known.has(k) ? (facts[k]?.trim() || "not given") : m));
}
