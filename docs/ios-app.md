# Putting the TrustiHost app on the App Store

The app lives in the `mobile/` folder. It's a thin iPhone wrapper around **trustihost.com/app**. Almost everything (screens, messages, cleans) comes from the website. That means **you don't need to resubmit the app when the portal changes**. You only resubmit for a new icon, a new name, or a new version of the wrapper itself.

What a cleaner sees:

1. You add them in **Cleaning → Cleaning team** with their mobile number, then tap **Text app invite**.
2. They get a text with the download link. They open the app and type their mobile number.
3. We text them a 6-digit code. They type it in and they're signed in. They don't need a password.
4. Tabs along the bottom: **My cleans**, **Messages**, **Account**. Hosts who sign in get **Cleans**, **Messages**, **Team**, **Account**.
5. When you message them from the web portal, their phone buzzes. If they haven't installed the app yet, they get a text instead (one text until they read it, so they're not spammed).

### Notifications

Everything goes to the 🔔 **Notifications** page (in the menu, and the **Alerts** tab in the app), and is also sent:

1. to the TrustiHost phone app, if they have it;
2. as a pop-up on any computer where they clicked **Turn on** (Chrome, Edge, Firefox or Safari on a Mac);
3. as a text, only if neither of those reached them. For messages, they get one text until they've read it.

| Who | Gets told when |
|---|---|
| Hosts | A cleaner messages; a clean needs a cleaner (and a reminder that morning if one is still unassigned for today or tomorrow); a clean is finished |
| Cleaners | Their host messages; they're given a clean, taken off one, or one is moved or cancelled (including when the booking is cancelled); a 7am summary of today's cleans |

Each person can switch any of these on or off for the phone app, the browser, and texts on the Notifications page.

To have new cleans handed out automatically, set a **Usual cleaner** in each home's settings (Properties → the home → Operations → Cleaning). New cleans from bookings go to that cleaner, and they're notified.

Pop-up alerts need no setup: the site creates its own security keys the first time it's used.

### Cleaners who work for several hosts

A cleaner uses **one login for every host**:

- When another TrustiHost host adds them with the same email or mobile number, they don't get a new password. They sign in as usual.
- **My cleans** shows every host's cleans together, each labelled with the host's name. There are buttons along the top to see one host at a time.
- **Messages** has one conversation per host.
- **Account** lists the hosts they clean for. They can leave a host, and a new password applies to every host at once.
- Each host only ever sees their own cleans and their own conversation with the cleaner. A host can't see the cleaner's other hosts.

---

## What you need (one-off)

| Thing | Why | Cost |
|---|---|---|
| A Mac with **Xcode** (free from the Mac App Store) | Apple only lets you build iPhone apps on a Mac | Free |
| An **Apple Developer** account, at developer.apple.com/programs | To publish on the App Store and send notifications | $99 a year |
| An iPhone for testing | To try it before Apple reviews it | You have one |

Sign up as an **Organisation** if TrustiHost is a company. The App Store then shows "TrustiHost Ltd" instead of your personal name. You'll need a D-U-N-S number, which is free and takes a few days.

---

## Step 1: Create the app's ID at Apple

1. Go to developer.apple.com → **Account** → **Certificates, IDs & Profiles** → **Identifiers** → **+**.
2. Choose **App IDs** → **App**.
3. Description: `TrustiHost`. Bundle ID (Explicit): `com.trustihost.cleaning`.
4. Under Capabilities, tick **Push Notifications**. Save.

## Step 2: Make the notification key (so the portal can buzz phones)

1. Same page → **Keys** → **+**.
2. Name it `TrustiHost push`. Tick **Apple Push Notifications service (APNs)**. Continue, then Register.
3. **Download** the `.p8` file. Apple only lets you download it once, so keep it somewhere safe.
4. Note the **Key ID** (10 characters) shown on that page.
5. Note your **Team ID**: top right of the developer site, or under Membership.

## Step 3: Add the settings in Vercel

In Vercel → your project → **Settings** → **Environment Variables**, add the following. Never paste these into a chat.

| Name | Value |
|---|---|
| `APNS_KEY` | Open the `.p8` file in TextEdit and paste **everything**, including the `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` lines |
| `APNS_KEY_ID` | The Key ID from step 2 |
| `APNS_TEAM_ID` | Your Team ID |
| `APNS_BUNDLE_ID` | `com.trustihost.cleaning` |
| `APNS_ENV` | Leave this out for the App Store. Set it to `sandbox` only while testing a build you installed straight from Xcode |
| `NEXT_PUBLIC_APP_STORE_URL` | Add this once the app is live, e.g. `https://apps.apple.com/app/id1234567890`. Until then, invites link to trustihost.com/app |

Redeploy after adding them. Text sign-in codes and text invites use the Twilio settings you already have.

## Step 4: Build it on the Mac

Open **Terminal** on the Mac and run these one at a time:

```bash
git clone https://github.com/kieronmenezes/Web-app.git
```
```bash
cd Web-app/mobile
```
```bash
npm install
```
```bash
npx cap sync ios
```
```bash
npx cap open ios
```

Xcode opens. Then:

1. Click **App** at the top of the left-hand list, then the **App** target → **Signing & Capabilities**.
2. Tick **Automatically manage signing** and choose your Team.
3. Click **+ Capability** → **Push Notifications**. Click **+ Capability** again → **Background Modes**, then tick **Remote notifications**.
4. **General** tab: set Version `1.0` and Build `1`.
5. **App icon:** in the left list open **App → Assets → AppIcon** and the TrustiHost icon (lilac T on dark indigo, 1024×1024, no transparency) is already there. Check it shows.
6. Plug in your iPhone, pick it at the top of Xcode, and press ▶︎ to try it. Set `APNS_ENV=sandbox` in Vercel while you test this way.

## Step 5: Send it to Apple

1. In Xcode choose **Any iOS Device** at the top, then **Product → Archive**.
2. When the Organizer window opens, click **Distribute App** → **App Store Connect** → **Upload**.
3. Go to **appstoreconnect.apple.com** → **Apps** → **+** → **New App**:
   - Name `TrustiHost`
   - Bundle ID `com.trustihost.cleaning`
   - SKU `trustihost-cleaning`
4. **TestFlight** tab: after about 15 minutes the build appears. Add yourself and a friendly cleaner as testers to try it on real phones first.
5. **App Store** tab, fill in:
   - **Subtitle:** "Run your short lets"
   - **Description:** "TrustiHost for hosts and their teams. Hosts see bookings, guest messages, cleans and maintenance in one place. Cleaners see today's cleans, follow the checklist room by room and add photos. Maintenance staff get repair jobs. Requires a TrustiHost account."
   - **Screenshots:** take them on an iPhone 15 Pro Max or 16 Pro Max (6.9-inch). Open the app, press side button + volume up.
   - **Privacy Policy URL:** `https://trustihost.com/privacy`. It's a draft: have your solicitor check it and fill in the company name, number and address first.
   - **App Privacy:** you collect **Name**, **Phone number**, **Email**, **Photos** and **Other user content** (messages). All are linked to the user and used for **App Functionality**. Not used for tracking.
   - **Category:** Business. **Age rating:** 4+.
6. **App Review Information** (very important):
   - **Sign-in required:** Yes. Give Apple a demo **host** login on an active (paid or Free) account with a few test listings, for example `appreview@trustihost.com`, plus a demo cleaner login. They'll use "Sign in with email and password instead".
   - **Notes:** "TrustiHost is business software for short-let hosts and the cleaners and maintenance staff they invite. Accounts are created and paid for on our website; the app has no sign-up or purchases. Hosts manage bookings, guest messages, cleans and repairs; cleaners complete checklists with photos and get push notifications. Accounts can be deleted in Profile → Delete my account. Use the demo logins provided."
7. Click **Add for Review**, then **Submit**. Review usually takes 1–3 days.

## Step 6: Once it's live

- Copy the App Store link and put it in Vercel as `NEXT_PUBLIC_APP_STORE_URL`. From then on, **Text app invite** sends people straight to the App Store.
- Changes to the portal show up in the app straight away. No resubmission needed.

---

### If Apple rejects it

- **Guideline 4.2 (minimum functionality / "just a website")**: reply that the app uses native phone notifications for new cleans and messages, the camera for checklist photos, and text-code sign-in made for cleaning staff. Attach a screenshot of a notification.
- **Guideline 2.1 (couldn't sign in)**: check the demo login still works and the demo cleaner has a clean assigned for today.

### Technical notes (for a developer)

- Capacitor 7 with Swift Package Manager. The config is in `mobile/capacitor.config.json`. `server.url` points at `https://trustihost.com/app` and `appendUserAgent` is `TrustiHostApp`. The web app looks for that word to switch on the bottom tab bar and register for notifications through `@capacitor/push-notifications`.
- Device tokens are saved through `POST /api/push/register` and removed on sign-out. Notifications are sent from `src/lib/push.ts` over HTTP/2 to APNs with a token-based (.p8) key.
- `mobile/www/index.html` is only the offline fallback page.
