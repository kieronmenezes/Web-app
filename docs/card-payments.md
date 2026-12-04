# Card payments for cleaner invoices

Hosts can pay a cleaner's invoice by card. The payment is made on the cleaner's **own** Stripe account,
so the money goes straight to the cleaner's bank. Stripe takes its standard card fee from the cleaner's payment.
TrustiHost never holds the money and takes no fee. Refunds and disputes are between the cleaner and Stripe.

## One-time setup (TrustiHost's Stripe account)

1. In the Stripe Dashboard, open **Connect** and click **Get started**. Choose the option where
   your users (the cleaners) get their own Stripe accounts and you're a platform/marketplace.
2. Fill in the platform profile Stripe asks for. Until Connect is switched on, cleaners see
   "Card payments aren't switched on for TrustiHost yet".
3. Optional, recommended: Stripe Dashboard → Developers → Webhooks → **Add endpoint**
   - URL: `https://trustihost.com/api/stripe/invoice-webhook`
   - Listen to: **Events on connected accounts**
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`
   - Copy the signing secret into Vercel as `STRIPE_INVOICE_WEBHOOK_SECRET`, then redeploy.

   Without the webhook, payments are still picked up when the host returns from Stripe or opens
   their invoices. With it, the invoice is marked paid the moment the payment goes through.

It uses the existing `STRIPE_SECRET_KEY`. Nothing else to add.

## How it works

- Cleaner: Invoices → Logo & details → **Card payments** → Set up card payments (Stripe's own page).
- Host: a **Pay £x by card** button appears on invoices from cleaners who have finished setup.
- When paid, the invoice is marked paid by card and the cleaner is notified. A card-paid invoice can't be
  "un-paid"; refunds are done by the cleaner in their Stripe account.
- Taking an invoice back, cancelling it, or marking it paid another way closes any open payment page,
  so an invoice can't be paid twice.

## iPhone app

`mobile/capacitor.config.json` now lets Stripe's payment and setup pages open inside the app.
This takes effect in the next app build sent to the App Store.
