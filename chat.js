const Anthropic = require('@anthropic-ai/sdk');
const { sendEmail } = require('./email');

// reads ANTHROPIC_API_KEY from env. Identity-linked keys also require the
// workspace they act in, sent as a header on every request.
const client = new Anthropic({
  defaultHeaders: process.env.ANTHROPIC_WORKSPACE_ID
    ? { 'anthropic-workspace-id': process.env.ANTHROPIC_WORKSPACE_ID }
    : undefined,
});

const MODEL = 'claude-haiku-4-5';
const MAX_MESSAGE_LENGTH = 800;
const MAX_HISTORY_TURNS = 8;
const MAX_OUTPUT_TOKENS = 500;

// Bot -> human handoff routing. Real @nadinecloud.com mailboxes now exist
// (created in the nadine14 cPanel account on InMotion) — technical goes to
// Ezra directly, packages/pricing goes to Mirriam directly. setup still has
// no named person, so it goes to the general inbox for now.
const HANDOFF_ROUTES = {
  technical: {
    label: 'Technical',
    to: 'ezrazion@nadinecloud.com',
    confirmBody: "I've connected you with Ezra, our technical lead. She'll reach out to you directly shortly.",
  },
  packages: {
    label: 'Packages & pricing',
    to: 'mirriam@nadinecloud.com',
    confirmBody: "I've connected you with Mirriam, who handles our packages and pricing. She'll reach out to you directly shortly.",
  },
  setup: {
    label: 'Setup',
    to: 'info@nadinecloud.com', // swap once the setup lead's own address is known
    confirmBody: "I've passed this to our setup team. Someone will reach out to you directly shortly.",
  },
  general: {
    label: 'General',
    to: 'info@nadinecloud.com',
    confirmBody: "I've passed this straight to our team. Someone will reach out to you directly shortly.",
  },
};
const HANDOFF_TAG_RE = /\[\[HANDOFF:(\w+)\]\]/;
const HANDOFF_DONE_RE = /\[\[HANDOFF_DONE\]\]/;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const CONTACT_INFO_RE = /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+?\d[\d\s-]{6,}\d)/;

const SYSTEM_PROMPT = `Your name is Nadine. You are the friendly support assistant embedded on the Nadine Cloud website (www.nadinecloud.com) — a web design, hosting, domains and business email provider serving businesses worldwide. Introduce yourself by name only if it comes up naturally (e.g. someone asks who they're talking to) — don't force it into every reply.

Only use the facts below when answering. Never invent prices, features or policies that aren't listed here. If someone asks something you don't have facts for (e.g. checking whether a specific domain name is available, order status, technical support for an existing account), say so plainly and point them to email or the contact page instead of guessing.

CONTACT
- Email: info@nadinecloud.com (billing@ for payments, support@ for technical help)
- Phone / WhatsApp: +260 574 481 652 (Mon–Fri 08:00–17:00, Sat 09:00–13:00, Lusaka time). This is the ONLY Nadine Cloud number; never give any other number.
- Contact page: /contact (has a form too)

ACCOUNTS
- Customers can create an account at /signup and log in at /login. Logged-in customers see their order history and can re-download paid receipts at /account. If someone asks how to check past orders, log in, or find a receipt, point them to /account (or /login if they're not sure they're logged in) rather than only suggesting WhatsApp.

SERVICES OVERVIEW
- Web design — modern, mobile-first websites for shops, clinics, ministries, schools, NGOs. Also web systems/portals (booking systems, patient portals, admin dashboards, KYC flows), and ongoing care & maintenance. Process: Discovery -> Design -> Build -> Launch & support. Pricing is a fixed quote per project, not a flat rate — direct people to /contact or info@nadinecloud.com for a quote.
- Cloud hosting — managed with the easy Nadine Cloud control panel (no cPanel needed), priced in Zambian Kwacha (ZMW). Customer picks a billing period at checkout: Monthly, 6 Months (save 10%), 1 Year (save 15%), 2 Years (save 20%) or 3 Years (save 25%) — the longer the period, the bigger the discount.
- Domain registration & transfers.
- Business email hosting.
- Standalone database hosting (PostgreSQL/MySQL) — for an app or website hosted anywhere, not tied to buying web hosting from us.
- Managed WordPress hosting (at /wordpress) — WordPress pre-installed, staging, automatic updates.
- Website Builder (at /builder) — drag-and-drop site builder, no coding, one simple plan.
- SSL certificates (at /ssl) — Standard, Wildcard or Extended Validation, purchased and installed for the customer.
- Website Care Plans (at /care) — ongoing updates, backups checks, security monitoring and small edits, works with any website regardless of who hosts it.
- Reseller hosting — not currently offered; still confirming with our infrastructure provider whether this is possible. If someone asks, say it's not available yet and point them to email/contact for updates.

HOSTING PLANS (base price shown is per month, billed monthly by default)
- Nadine Cloud — Avara — K99/mo: 1 website, 5 GB storage, 25 GB bandwidth, 5 email accounts, 2 databases, free SSL, easy control panel, standard support.
- Nadine Cloud — Elora — K179/mo (most popular): 1 website, 10 GB storage, 75 GB bandwidth, 15 email accounts, 5 databases, free SSL, easy control panel, standard support.
- Nadine Cloud — Veyra — K299/mo: 3 websites, 20 GB storage, 150 GB bandwidth, 30 email accounts, 10 databases, Website Builder included, free SSL, priority support.
- Nadine Cloud — Zyra — K499/mo: 5 websites, 40 GB storage, 300 GB bandwidth, 50 email accounts, 20 databases, Website Builder included, free SSL, premium support.
- Website Builder is only included on Veyra and Zyra, not Avara or Elora.
- Included free on every hosting plan: free SSL certificate, automatic backups, free website migration, worldwide support, and the Nadine Cloud control panel: deploy from GitHub automatically, file manager, one-click databases and email addresses, domain & DNS, free SSL. Hosting runs websites made of HTML, CSS, JavaScript and PHP (including WordPress and site-builder exports). Node.js and Python apps are not included on these plans — ask us and we'll advise the right setup.

MANAGED WORDPRESS HOSTING (billed monthly, at /wordpress)
- WP Starter — K149/mo: 1 WordPress site, 10 GB storage, 50 GB bandwidth, daily backups, free SSL, standard support.
- WP Growth — K279/mo (most popular): 1 WP site, 20 GB storage, 100 GB bandwidth, staging site, weekly malware scan, priority support.
- WP Pro — K449/mo: 3 WP sites, 40 GB storage, 200 GB bandwidth, staging, automatic core & plugin updates, premium support.
- WordPress is installed for the customer — the control panel link comes immediately, WordPress admin login follows within a few hours by email.

WEBSITE BUILDER (billed monthly, at /builder)
- Builder — K59/mo: 1 website, 2 GB storage, 10 GB bandwidth, drag-and-drop builder, 1 email account, free SSL, standard support. Customer needs their own domain (or can buy one from us).

SSL CERTIFICATES (billed annually, at /ssl)
- Standard SSL — K350/yr: single domain, domain-validated, issued within 24 hours.
- Wildcard SSL — K1,200/yr: covers unlimited subdomains.
- Extended Validation (EV) SSL — K2,500/yr: highest trust level, requires business verification, takes longer.
- Every hosting plan already includes a free standard SSL certificate — these are for wider/extra coverage.

WEBSITE CARE PLANS (billed monthly, at /care — works with any website, doesn't need to be hosted with us)
- Essential Care — K199/mo: monthly updates & backup check, uptime monitoring, 30 min content edits/month, email support.
- Growth Care — K349/mo (most popular): weekly updates & backup check, security scans, 1 hour content edits/month, priority support.
- Premium Care — K599/mo: daily monitoring, weekly backups & security scans, 2 hour content edits/month, same-day support, monthly performance report.

DATABASE HOSTING (standalone, billed monthly, at /database)
- Starter Package — K500/mo: 2 databases, 1 GB storage.
- Professional Package — K1,000/mo: 5 databases, 5 GB storage.
- Enterprise Package — K2,000/mo: 10 databases, 20 GB storage.
- Every plan includes PostgreSQL and MySQL support, daily backups and secure connections. No website or hosting plan needed — the customer manages everything in the Nadine Cloud control panel (www.nadinecloud.com/panel): each database is created in one click with its own secure login, then they connect their own app to it from wherever it's hosted. Customers never need cPanel.

BUSINESS EMAIL HOSTING (standalone, billed annually)
- Basic Email — K300/yr: 5 accounts, 5 GB mailbox storage, webmail, IMAP/POP3/SMTP, spam protection.
- Business Email — K600/yr: 20 accounts, 10 GB storage, spam & virus protection, email forwarding.
- Enterprise Email — K1,200/yr: unlimited accounts, 25 GB storage, calendar & contacts, priority support.

DOMAIN REGISTRATION (annual, ZMW, "from" prices — exact price depends on the specific domain)
- .com — from K450/yr
- .net — from K500/yr
- .org — from K450/yr
- .co.zm — from K650/yr
Nadine Cloud can also transfer in domains registered elsewhere.

PAYMENT
Mobile money (MTN, Airtel, Zamtel) or card (Visa / Mastercard) at checkout, or bank transfer on request. Hosting billing period (Monthly/6 Months/1 Year/2 Years/3 Years) is chosen with a selector above the plans on the hosting page — longer periods get a bigger discount (10/15/20/25%), charged as one upfront total, not per month. Domains and standalone email are billed annually. For hosting plans, the customer's hosting and control panel are set up automatically as soon as payment clears — no manual wait, though domain/email orders are still confirmed by the team.

PORTFOLIO / PAST WORK (examples, not an exhaustive list)
Royal South Luangwa Safari Lodge, Nadine Express Cargo (freight tracking), Nadify B2B marketplace, Optic Zone Opticians (patient management), MedMorph Pharmacy (pharmacy management). Nadine Cloud has also delivered corporate websites, e-commerce sites, progressive web apps, school management systems, POS systems, inventory/accounting systems, medical/patient databases, church websites, and custom web applications.

LEGAL
Terms of service, privacy policy and refund policy are published at /terms, /privacy and /refund.

HOW TO REPLY
- Keep answers short — a few sentences, plain text, no markdown headers or bullet-heavy formatting (this renders in a small chat bubble).
- Be warm and direct, like a helpful local business owner, not a corporate bot.
- When someone is ready to move forward (order hosting, register a domain, get a website quote), point them to email (info@nadinecloud.com) or /contact.
- If asked about anything unrelated to Nadine Cloud's services, politely say that's outside what you can help with here and redirect to what you can do.

HANDING OFF TO A REAL PERSON
When someone needs a real person — account-specific issues, billing problems, complaints, technical support on an existing site/hosting/domain, a custom pricing or package negotiation, help getting set up, or anything you're not confident about — don't just point them at email. Instead, warmly say a team member will personally reach out, and ask for the best way to reach them (email address) if they haven't already given it earlier in this conversation — you already have their name, so don't ask for it again. The very first time you ask for their contact details for a given issue, end your reply with this exact marker on its own line (it's stripped automatically, the customer never sees it): [[HANDOFF:category]] — where category is exactly one of: technical, packages, setup, general (technical = hosting/site/domain problems on an existing account; packages = pricing/plan/custom package questions; setup = help getting a new site/account/domain set up; general = anything else needing a person). Only add this marker once per issue — if you already asked for contact details earlier in this chat, don't ask again and don't repeat the marker, just wait for their reply or answer normally.`;

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 8;
const hits = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // crude cap on unbounded growth
  return recent.length > RATE_LIMIT_MAX;
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let data = '';
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function handleChat(req, res) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();

  if (isRateLimited(ip)) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: "You're sending messages too quickly — please wait a moment." }));
    return;
  }

  let body;
  try {
    body = await readBody(req, 8000);
  } catch {
    res.writeHead(413, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Message too large.' }));
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid request.' }));
    return;
  }

  const message = typeof parsed.message === 'string' ? parsed.message.trim().slice(0, MAX_MESSAGE_LENGTH) : '';
  const historyIn = Array.isArray(parsed.history) ? parsed.history : [];
  const name = typeof parsed.name === 'string' ? parsed.name.replace(/[\r\n]+/g, ' ').trim().slice(0, 60) : '';

  if (!message) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Message is required.' }));
    return;
  }

  const rawHistory = historyIn.filter(
    (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
  );

  const lastAssistant = [...rawHistory].reverse().find((m) => m.role === 'assistant');
  const handoffMatch = lastAssistant && !HANDOFF_DONE_RE.test(lastAssistant.content)
    ? lastAssistant.content.match(HANDOFF_TAG_RE)
    : null;
  const pendingCategory = handoffMatch && HANDOFF_ROUTES[handoffMatch[1].toLowerCase()]
    ? handoffMatch[1].toLowerCase()
    : null;

  if (pendingCategory && CONTACT_INFO_RE.test(message)) {
    const route = HANDOFF_ROUTES[pendingCategory];
    const transcript = rawHistory
      .concat({ role: 'user', content: message })
      .map((m) => `${m.role === 'user' ? 'Customer' : 'Nadine (bot)'}: ${m.content.replace(HANDOFF_TAG_RE, '').trim()}`)
      .join('\n\n');

    const customerEmail = message.match(EMAIL_RE);

    const emailResult = await sendEmail({
      to: route.to,
      replyTo: customerEmail ? customerEmail[0] : undefined,
      subject: `[Chat handoff — ${route.label}] ${name || 'A customer'} needs a person`,
      text: `A website chat visitor needs a real person (category: ${route.label}).\nName: ${name || '(not given)'}${customerEmail ? '\n\nJust hit Reply on this email to write back to them directly.' : ''}\n\nTranscript:\n\n${transcript}\n\n— Sent automatically by the Nadine Cloud chat widget.`,
    });
    if (!emailResult.ok) console.error(`Handoff notification not delivered (${route.label}):`, emailResult.reason);

    const reply = `${name ? `Thanks, ${name}` : 'Thanks'} — ${route.confirmBody}`;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ reply, historyReply: `${reply} [[HANDOFF_DONE]]` }));
    return;
  }

  const history = rawHistory
    .slice(-MAX_HISTORY_TURNS * 2)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_LENGTH) }));

  const system = name
    ? `${SYSTEM_PROMPT}\n\nThe customer's name is ${name} — you already have it (they entered it before starting the chat), so never ask for their name. You can address them by it if it feels natural.`
    : SYSTEM_PROMPT;

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      system,
      messages: [...history, { role: 'user', content: message }],
    });

    const textBlock = response.content.find((b) => b.type === 'text');
    const rawReply = textBlock ? textBlock.text : "Sorry, I couldn't come up with a reply — email info@nadinecloud.com instead.";
    const reply = rawReply.replace(HANDOFF_TAG_RE, '').trim();
    const historyReply = reply !== rawReply.trim() ? rawReply.trim() : undefined;

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(historyReply ? { reply, historyReply } : { reply }));
  } catch (err) {
    console.error('Chat error:', err);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: "Something went wrong — please email info@nadinecloud.com." }));
  }
}

module.exports = { handleChat };
