# TikTok leads for ClipSpike (@trending.stream.clips)

Written 2026-12-16. TikTok menu names come from its help pages; nobody has clicked through them in your account.

**Plan:** publish the privacy page, try the free organic form, then run a $20/day paid test. Send every lead to the free VOD Checker (it works on a phone) and email the Windows trial for later.

## Read first

| Fact | What it changes |
|---|---|
| ClipSpike's site offers **Twitch only**. | Don't say it clips Kick or YouTube. The form asks the platform so you can measure demand. |
| The app is **Windows only**: 7 days free, no card, then $39 once. Mac is a waitlist. | Ask which computer they use. |
| TikTok viewers are on phones and can't install a Windows app there. | Thank-you button goes to the VOD Checker. |
| A clips account mostly draws **viewers**, not streamers. | Ads must call out streamers and clippers by name. |
| The organic form asks only for contact details. | Custom questions need the paid Instant Form. |
| $39 one-time leaves little room for paid leads. | Do the math in [Testing plan](#testing-plan) before spending. |

Website: `https://clipspike.com/` · Privacy URL for both forms: `https://clipspike.com/lead-privacy.html`

---

# Part 1: Manual steps you do in TikTok

## 0. Before either path

- [ ] Merge and deploy `site/lead-privacy.html`, then open the URL on your phone. TikTok rejects a form whose privacy link doesn't load.
- [ ] Switch @trending.stream.clips to a Business Account (Settings and privacy → Account → Switch to Business Account). This can limit the music you can use.
- [ ] Set up the lead delivery in [Part 3](#part-3-code-and-delivery), so the first lead isn't left sitting.

Privacy policy must: be public without login, name the company and a contact, say what you collect (name, email, phone, answers), why, who receives it, how long you keep it and how to delete it. The new page does all of that.

## A. Organic "Get Leads" form (free)

Needs a **Verified Business Account**, age 18+, TikTok 25.9.0+. US accounts are eligible. Verification uses business registration documents; some pages also mention a 1,000-follower route. If the app won't let you in, skip to path B and put the VOD Checker link in your bio.

- [ ] Profile → menu (top right) → **Business Suite** → **Get Leads**
- [ ] Accept the terms → **Start getting leads**
- [ ] Goal / CTA: **Sign up**
- [ ] Paste the business description from Part 2
- [ ] Ask for **Name** and **Email** only (leave phone off)
- [ ] **Preview** → **Next**
- [ ] Privacy Policy: `https://clipspike.com/lead-privacy.html` → **Next**
- [ ] **Preview** → **Submit**. Review can take up to 24 hours.
- [ ] Once approved, confirm the button shows on your profile.
- [ ] Attach to a video: on the posting screen, **Add link** → **Get leads**. (TikTok's page doesn't give this path, so the labels may differ.)

## B. Paid Instant Form (recommended for volume)

### Campaign and ad group

- [ ] [ads.tiktok.com](https://ads.tiktok.com) → create the ad account, add payment yourself
- [ ] **Campaigns** → **Create** → objective **Lead generation**
- [ ] Ad group → Optimization location: **Instant Form**

| Setting | Start with |
|---|---|
| Placement | TikTok only |
| Location | United States |
| Age | 18+ |
| Language | English |
| Interests / behaviours | None (broad). Add Gaming later if leads are off-target. |
| Budget | $20/day on the ad group (TikTok's minimum), campaign budget unlimited |
| Bidding | Maximum delivery, goal: leads |
| Ad groups | One. Splitting $20 teaches nothing. |

### The form

At the ad level: **Destination** → **+ Create** (or **Tools** → **Instant Page** → **Create** → **Instant Form**).

- [ ] Template: **Lead qualification form**
- [ ] **Content** tab: Introduction, Questions, Privacy, from Part 2
- [ ] Personal info: **Email** and **Name**. No phone for the first test.
- [ ] Privacy: Company Name `AST Labs`, Link `https://clipspike.com/lead-privacy.html`
- [ ] **Final Page** tab: thank-you copy and button from Part 2
- [ ] **Settings** tab: Form Type **More Volume** (no review screen). Switch to Higher Intent only if leads are junk.
- [ ] Field Names: `email`, `name`, `stream_platform`, `weekly_hours`, `computer`, `main_need`
- [ ] Preview on your phone, then **Complete**. A completed form **cannot be edited**, only copied.

If you add phone later, add a custom disclaimer asking permission to call or text, set to **optional**.

### The ad

- [ ] Identity: @trending.stream.clips. Prefer a **Spark Ad** (your own existing post).
- [ ] Ad text and CTA **Sign Up** from Part 2
- [ ] **Destination**: attach the completed Instant Form
- [ ] Review everything, then publish.

---

# Part 2: Copy to paste

TikTok shows a character counter in each field; its help pages don't list the limits.

**Business description**

```text
ClipSpike finds the moments your Twitch chat reacted to and helps you turn them into clips.
```

**Headline and intro**

```text
Stop scrubbing your VODs
```

```text
ClipSpike for Windows watches your Twitch chat and saves 30-second vertical clips when it spikes. Tell us how you stream and we'll send the free trial.
```

**Questions** (all multiple choice, 4 total)

```text
Where do you stream?
- Twitch
- Kick
- YouTube
- I clip other streamers
- I don't stream or clip
```

```text
How many hours a week do you stream?
- Under 5
- 5 to 15
- More than 15
- I don't stream yet
```

```text
What computer do you use?
- Windows PC
- Mac
- Console or phone only
```

```text
What do you need most?
- Finding the good moments
- Saving clips while I'm live
- Making clips vertical
- Just looking
```

**Thank-you page**

```text
Headline: You're in
Description: Check your email. Want a taste now? Paste a public Twitch replay into our free VOD Checker. No login.
Button: Try it free
URL: https://clipspike.com/vod-checker/?utm_source=tiktok&utm_medium=paid&utm_campaign=lead_form
```

**Ad text** (CTA button: Sign Up)

```text
Streamers: your best moment is buried in a 4-hour VOD.
```

```text
Chat went crazy. Did you save the clip?
```

```text
Twitch streamers: clips saved while you're still live.
```

```text
Clippers: stop watching whole VODs to find one moment.
```

```text
Free for 7 days on Windows. No card.
```

---

# Part 3: Code and delivery

## Recommended: Make, straight to a Google Sheet (no code)

1. Make → new scenario → **TikTok Lead Forms** → watch new leads → connect the ad account → pick the form.
2. Add **Google Sheets → Add a row**, using the columns under [Field mapping](#field-mapping).
3. Add **Gmail → Send an email** with the welcome template.
4. Run a test lead, then turn the scenario on. Set the fastest schedule your plan allows.

Zapier works too: trigger **TikTok lead generation → New Lead**. From Ads Manager: **Tools** → **Leads Center** → **Connect CRM**. Check your plan covers the app.

Check that the organic form also appears in the trigger's form list. If it doesn't, download those leads from Leads Center by hand, daily. Leads Center keeps them for about 90 days.

## Optional: your own webhook

Use this if you want de-duplication and one-request deletion. Code: [api/tiktok-lead.js](../api/tiktok-lead.js), tests: [test/tiktok-lead.test.js](../test/tiktok-lead.test.js). It stores in the Redis (Upstash) the VOD Checker already uses, for 12 months.

```bash
openssl rand -hex 32
```

In Vercel, set `LEAD_WEBHOOK_SECRET` to that value and, optionally, `LEAD_FORWARD_URL`. Deploy. The URL should be `https://api.clipspike.com/api/tiktok-lead`.

In Make (**HTTP → Make a request**) or Zapier (**Webhooks by Zapier**, a paid feature):

```text
Method:  POST
URL:     https://api.clipspike.com/api/tiktok-lead
Headers: Authorization: Bearer YOUR_SECRET
         Content-Type: application/json
```

```json
{
  "email": "streamer@example.com",
  "name": "Sam",
  "stream_platform": "Twitch",
  "weekly_hours": "5 to 15",
  "computer": "Windows PC",
  "main_need": "Saving clips while I'm live",
  "form_name": "clipspike-v1",
  "campaign_name": "us-broad-test",
  "lead_id": "123"
}
```

| Reply | Meaning |
|---|---|
| 201 | Stored (and forwarded) |
| 200 `duplicate` | Already have this email |
| 200 `suppressed` | This address opted out; nothing stored or sent |
| 401 / 422 | Wrong secret / bad email |
| 502 / 503 | Try again (forward or store failed, or not configured) |

To unsubscribe someone or delete their data, send `DELETE` with `{"email": "..."}` and the same headers, then remove their sheet row and Leads Center entry. The webhook keeps a hash of the address so it cannot be added again.

TikTok also has a direct lead webhook for developer apps. This endpoint doesn't verify TikTok's signature, so don't point TikTok at it directly.

### Sheet + email notice without Make (for `LEAD_FORWARD_URL`)

Google Sheet → Extensions → Apps Script. Deploy as **Web app** (execute as you, access: anyone). Use the web app URL with `?key=LONG_RANDOM_TEXT` added.

```javascript
const KEY = 'LONG_RANDOM_TEXT';
const COLUMNS = ['received_at', 'email', 'name', 'stream_platform', 'weekly_hours',
  'computer', 'main_need', 'campaign_name', 'ad_name', 'form_name', 'lead_id', 'source'];

function doPost(e) {
  if (e.parameter.key !== KEY) return ContentService.createTextOutput('no');
  const lead = JSON.parse(e.postData.contents);
  SpreadsheetApp.getActiveSpreadsheet().getSheets()[0]
    .appendRow(COLUMNS.map(name => lead[name] || ''));
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'New ClipSpike lead', lead.email);
  return ContentService.createTextOutput('ok');
}
```

Apps Script answers 200 even on some errors, so send a test lead and confirm the row appears.

## Email templates

US law (CAN-SPAM) needs a postal address and a way to opt out. Use your mailbox address, not your home.

**Email 1: right away**

```text
Subject: Your ClipSpike trial

Hi {{name}},

Thanks for signing up.

On your phone now: paste a public Twitch replay here and see the top chat spikes.
https://clipspike.com/vod-checker/?utm_source=tiktok&utm_medium=email&utm_campaign=welcome

On your Windows PC later: download the 7-day trial (no card).
https://clipspike.com/windows.html?utm_source=tiktok&utm_medium=email&utm_campaign=welcome

Reply if anything gets stuck.
Austin, ClipSpike

{{MAILING_ADDRESS}}
Don't want these? Reply "unsubscribe".
```

**Mac users** get this instead of the Windows line:

```text
There's no public Mac version yet. Join the waitlist: https://clipspike.com/app/pro/?platform=mac
The VOD Checker above works today.
```

**Email 2: day 2**

```text
Subject: Your first clip in 3 steps

1. Install ClipSpike on the PC you have open while you stream.
2. Add your Twitch channel. No Twitch password needed.
3. Start capture before you go live. Chat spikes get saved as vertical MP4s.

https://clipspike.com/windows.html

{{MAILING_ADDRESS}}
Don't want these? Reply "unsubscribe".
```

**Email 3: day 6**

```text
Subject: Your trial ends soon

If ClipSpike caught moments you'd have missed, it's $39 once for two computers.
https://clipspike.com/windows.html

If it didn't, tell me what went wrong. I read every reply.

{{MAILING_ADDRESS}}
Don't want these? Reply "unsubscribe".
```

The trial starts when they install, not when they sign up, so don't state a date.

## Browser helper (optional, and skippable)

[tools/tiktok-open-instant-form.mjs](../tools/tiktok-open-instant-form.mjs) opens Ads Manager and heads toward the form editor. You log in, fill in, review and publish. It hasn't been run against a real account, and TikTok's terms restrict automation. For one form, clicking by hand is faster.

---

# Part 4: Best practices

## Creative

- Use footage you have **written permission** to advertise with: your own screen recordings, or streamers who agreed. A clips repost is not permission for an ad.
- Format: 9:16, 15 to 30 seconds. Keep text out of the top 130px, bottom 320px and right 120px.
- Mute swears and censor them with `*` in captions.
- Name the viewer in the first 2 seconds: "Streamers, watch this."
- Turn on **Content disclosure → Your brand** on organic promo posts.

| Video idea | Shows |
|---|---|
| Chat meter spikes, then the clip appears | The core feature |
| "4-hour VOD → 3 moments" screen recording | VOD Checker |
| Wide stream vs vertical result | Output |
| "I left it running for one stream. Here's what it saved." | Proof (use a real run) |

## Follow-up speed

- Welcome email within 5 minutes. Read replies the same day.
- Never work from Leads Center alone.

## Testing plan

| Step | Do | Move on when |
|---|---|---|
| 1. Plumbing | One test lead end to end | Row and email arrive |
| 2. Organic, 2 weeks | 3 to 5 promo posts with the form or bio link | You know which hook gets taps |
| 3. Paid, 7 days | $20/day (about $140), 3 videos, one ad group | See below |

**The math before spending:** the most a lead is worth is `$39 × (share who buy)`, before fees. If 5 in 100 leads buy, that's **$1.95 per lead**. That 5% is a guess, not data. Stop the test if 50+ leads produce no installs, or if cost per lead stays far above what your real buy rate supports.

Track: leads → % Twitch on Windows → checker visits → trial downloads → purchases.

## Field mapping

| TikTok field | Sheet / CRM column | Notes |
|---|---|---|
| Email | `email` | Unique key |
| Name | `name` | |
| Where do you stream? | `stream_platform` | Segment |
| Hours per week | `weekly_hours` | Priority |
| Computer | `computer` | Picks the Windows or Mac email |
| What do you need most? | `main_need` | |
| Campaign / ad name | `campaign_name`, `ad_name` | Attribution |
| Form name | `form_name` | |
| Lead ID | `lead_id` | For support and deletion |
| Submit time | `submitted_at` | |
| (set by you) | `status` | new → emailed → installed → bought / unsubscribed |

**Hot lead:** Twitch + Windows PC + 5 or more hours a week. Email them personally.
