import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { useSite } from '../../context/SiteContext';

interface PolicySection {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

function LegalShell({
  title,
  eyebrow,
  description,
  lastUpdated,
  sections,
}: {
  title: string;
  eyebrow: string;
  description: string;
  lastUpdated: string;
  sections: PolicySection[];
}) {
  const { bundle } = useSite();
  const business = bundle?.site_content?.business_settings || {};
  const companyName = business.company_name || 'HY Solution';
  const email = business.email || 'support@hysolutions.co.in';
  const phone = business.phone || '';
  const address = business.address || 'India';
  const gstin = business.gstin || '';

  return (
    <div className="animate-in">
      <SeoHead title={title} description={description} />
      <section className="page-hero">
        <div className="container" style={{ maxWidth: 920 }}>
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          <p className="text-sm text-muted mb-0">
            Effective Date: <strong>{lastUpdated}</strong> · Applies to {companyName} (https://hysolutions.co.in)
          </p>
          <div className="flex wrap gap-2 mt-6">
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="chip" style={{ textTransform: 'none' }}>
                {s.heading}
              </a>
            ))}
          </div>
        </div>
      </section>

      <div className="container section" style={{ maxWidth: 920 }}>
        <div className="flex-col gap-5">
        {sections.map((s) => (
          <section key={s.id} id={s.id} className="card" style={{ scrollMarginTop: 96 }}>
            <h2 style={{ fontSize: '1.25rem', marginBottom: 12 }}>{s.heading}</h2>
            {s.paragraphs.map((p, idx) => (
              <p key={idx} className="text-sm" style={{ lineHeight: 1.75 }}>
                {p}
              </p>
            ))}
            {s.bullets && s.bullets.length > 0 && (
              <ul className="text-sm text-muted mb-0" style={{ paddingLeft: 20, lineHeight: 1.75 }}>
                {s.bullets.map((b, idx) => (
                  <li key={idx} className="mb-1">{b}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

        <section className="card card-tonal">
          <div className="flex items-start gap-3">
            <span className="icon-badge mb-0" style={{ width: 42, height: 42, marginBottom: 0 }}>
              <Icon name="mail" size={20} />
            </span>
            <div>
              <h3 style={{ fontSize: '1.1rem', marginBottom: 6 }}>Questions or Policy Requests</h3>
              <p className="text-sm mb-2">
                Contact <strong>{companyName}</strong> at{' '}
                <a href={`mailto:${email}`} className="font-semibold">{email}</a>
                {phone ? ` · ${phone}` : ''}.
              </p>
              <p className="text-xs text-muted mb-0">
                Address: {address}{gstin ? ` · GSTIN: ${gstin}` : ''}
              </p>
            </div>
          </div>
        </section>
      </div>

      <div className="flex wrap gap-3 mt-8">
        <Link to="/privacy-policy" className="btn btn-outlined btn-sm">Privacy Policy</Link>
        <Link to="/terms-and-conditions" className="btn btn-outlined btn-sm">Terms &amp; Conditions</Link>
        <Link to="/refund-policy" className="btn btn-outlined btn-sm">Refund Policy</Link>
        <Link to="/contact" className="btn btn-tonal btn-sm">Contact Support</Link>
      </div>
      </div>
    </div>
  );
}

export function PrivacyPolicyPage() {
  const { bundle } = useSite();
  const business = bundle?.site_content?.business_settings || {};
  const company = business.company_name || 'HY Solution';
  const email = business.email || 'support@hysolutions.co.in';

  const sections: PolicySection[] = [
    {
      id: 'information-collected',
      heading: '1. Information We Collect',
      paragraphs: [
        `${company} collects only the information necessary to deliver digital services, prepare quotations, manage projects, process payments, generate tax invoices, and provide customer support.`,
      ],
      bullets: [
        'Account & Contact Details: Full name, email address, phone number, company name, billing address, and optional GSTIN.',
        'Project & Enquiry Content: Requirements submitted via contact forms, quotation approvals, milestone notes, support tickets, and files uploaded to the private document vault.',
        'Payment Metadata: Order IDs, transaction references, payment method groups, payment status, refund records, and invoices. We do not store card numbers, CVVs, UPI PINs, or net-banking credentials.',
        'Technical & Analytics Data: Basic browser/device metadata, IP address in security audit logs, and aggregated page-view analytics (where enabled via Firebase Analytics).',
      ],
    },
    {
      id: 'how-we-use',
      heading: '2. How We Use Your Information',
      paragraphs: [
        'We use collected information strictly for legitimate business operations and delivering the services you request:',
      ],
      bullets: [
        'Reviewing project enquiries and issuing itemized quotations and contracts.',
        'Activating projects, tracking milestones/tasks, and sharing private project documents securely.',
        'Processing payments, server-side verification, refunds, and tax-compliant PDF invoicing through Cashfree Payments.',
        'Sending transactional updates about quotations, project status, invoices, support tickets, and password resets.',
        'Protecting the platform against unauthorized access, fraud, abuse, and security incidents via role-based access control and audit logs.',
      ],
    },
    {
      id: 'data-storage-security',
      heading: '3. Storage, Security & Customer Isolation',
      paragraphs: [
        'Application data is stored securely in Google Cloud Firestore with strict server-side access controls. Passwords are hashed using bcrypt before storage, sessions use signed JWT tokens with rotating refresh tokens, and every customer account is strictly isolated so customers can never view another customer’s projects, quotations, documents, invoices, or support tickets.',
        'While we apply industry-standard safeguards including HTTPS/TLS in transit, role-based permissions, file-type validation, and rate limiting, no online service can guarantee absolute security.',
      ],
    },
    {
      id: 'third-parties',
      heading: '4. Third-Party Service Providers',
      paragraphs: [
        'We do not sell or rent your personal data. We share minimum necessary data only with trusted infrastructure providers strictly to operate the platform:',
      ],
      bullets: [
        'Cashfree Payments: Secure online payment order processing, verification, webhooks, and refunds.',
        'Google Cloud / Firebase: Cloud Firestore database hosting and optional Firebase Analytics on public pages.',
        'Cloud Hosting & Email Providers: Hosting the web app/API and delivering transactional emails when configured.',
      ],
    },
    {
      id: 'cookies-retention',
      heading: '5. Local Storage, Cookies & Data Retention',
      paragraphs: [
        'Our application uses browser local storage strictly for essential functions such as authentication session tokens and your light/dark theme preference. Public pages may use Firebase Analytics to understand aggregate site traffic.',
        'We retain business records such as invoices, payment logs, and audit trails for as long as required under applicable Indian tax, accounting, and legal obligations.',
      ],
    },
    {
      id: 'your-rights',
      heading: '6. Your Rights & Data Requests',
      paragraphs: [
        `You may review and update your profile details anytime inside the Customer Portal. To request a copy, correction, or deletion of your personal data (subject to mandatory financial/tax retention rules), email us at ${email}.`,
      ],
    },
  ];

  return (
    <LegalShell
      eyebrow="Legal"
      title="Privacy Policy"
      description={`Privacy Policy explaining how ${company} collects, secures, stores, and processes customer data and payment information.`}
      lastUpdated="December 20, 2026"
      sections={sections}
    />
  );
}

export function TermsPage() {
  const { bundle } = useSite();
  const business = bundle?.site_content?.business_settings || {};
  const company = business.company_name || 'HY Solution';

  const sections: PolicySection[] = [
    {
      id: 'acceptance',
      heading: '1. Acceptance of Terms',
      paragraphs: [
        `By accessing https://hysolutions.co.in, creating a Customer Portal account, approving a quotation, or engaging ${company} for digital services, you agree to be bound by these Terms & Conditions, our Privacy Policy, and our Refund Policy.`,
      ],
    },
    {
      id: 'scope-quotations',
      heading: '2. Services, Scope & Quotations',
      paragraphs: [
        'All project engagements are governed by the scope, deliverables, pricing, tax breakdown, timeline estimates, and milestone schedule specified in the approved quotation or written Statement of Work.',
        'Any requested features, integrations, or revisions outside the approved scope may require a change request or revised quotation with adjusted pricing and timelines.',
      ],
    },
    {
      id: 'accounts',
      heading: '3. Customer Accounts & Acceptable Use',
      paragraphs: [
        'You are responsible for keeping your portal login credentials confidential and notifying us immediately of any unauthorized access. You agree not to misuse the platform, upload malicious files, attempt to access other accounts’ data, or interfere with service availability.',
      ],
    },
    {
      id: 'payments-invoicing',
      heading: '4. Payments, Taxes & Invoicing',
      paragraphs: [
        'Online payments are processed securely through Cashfree Payments. Projects typically commence once the agreed advance payment is verified server-side. Applicable taxes (such as GST, where applicable) are clearly itemized on quotations and tax invoices.',
        'Final deliverables, source-code transfers, or production handovers are completed upon receipt of all due milestone and final balance payments.',
      ],
    },
    {
      id: 'ip-ownership',
      heading: '5. Intellectual Property & Handover',
      paragraphs: [
        'You retain full ownership of all brand assets, content, and data you provide to us. Upon full and final payment of all applicable fees, ownership of custom project deliverables created specifically for you transfers as outlined in the approved quotation, excluding reusable third-party libraries, open-source packages, and our pre-existing internal frameworks/tooling.',
      ],
    },
    {
      id: 'client-responsibilities',
      heading: '6. Client Cooperation & Timelines',
      paragraphs: [
        'Delivery timelines depend on timely feedback, approvals, access credentials, and content supplied by the client. Delays in client input or third-party approvals may shift milestone and launch dates accordingly.',
      ],
    },
    {
      id: 'warranty-liability',
      heading: '7. Warranties, Liability & Governing Law',
      paragraphs: [
        `Services are delivered with commercially reasonable skill and care. To the maximum extent permitted by law, ${company}’s aggregate liability arising from any engagement is limited to the total fees actually paid by the client for the specific quotation or project giving rise to the claim.`,
        'These Terms are governed by the laws of India, and any disputes shall be subject to the exclusive jurisdiction of competent courts in India.',
      ],
    },
    {
      id: 'updates',
      heading: '8. Changes to These Terms',
      paragraphs: [
        'We may update these Terms periodically to reflect service, legal, or regulatory updates. Updated versions take effect when published on this page with a revised Effective Date.',
      ],
    },
  ];

  return (
    <LegalShell
      eyebrow="Legal"
      title="Terms & Conditions"
      description={`Terms and Conditions governing use of ${company} websites, customer portal, quotations, project delivery, and online payments.`}
      lastUpdated="December 20, 2026"
      sections={sections}
    />
  );
}

export function RefundPolicyPage() {
  const { bundle } = useSite();
  const business = bundle?.site_content?.business_settings || {};
  const company = business.company_name || 'HY Solution';
  const email = business.email || 'support@hysolutions.co.in';

  const sections: PolicySection[] = [
    {
      id: 'overview',
      heading: '1. Overview',
      paragraphs: [
        `${company} builds custom digital solutions, software platforms, designs, and engineering services tailored to each client. Because project work involves reserved engineering capacity and custom deliverables, refunds and cancellations follow the milestone-based policy below.`,
      ],
    },
    {
      id: 'cancellation',
      heading: '2. Cancellation Before Project Kickoff',
      paragraphs: [
        `If you cancel an approved quotation in writing (via email to ${email} or a Support Ticket) before project discovery or development work begins, you are eligible for a full refund of the advance payment, minus any non-refundable third-party charges already incurred on your behalf (such as domain, hosting, or paid software licenses).`,
      ],
    },
    {
      id: 'in-progress',
      heading: '3. Cancellation During Active Development',
      paragraphs: [
        'Once work has commenced on a project or milestone:',
      ],
      bullets: [
        'Payments for completed and delivered milestones are non-refundable.',
        'If you cancel mid-milestone, any unearned balance after deducting completed work, documented engineering hours, and committed third-party expenses may be refunded or credited toward future services.',
        'Monthly maintenance or retainer plans may be cancelled prior to the next billing cycle to avoid upcoming charges; fees for the active cycle are non-refundable once support work begins.',
      ],
    },
    {
      id: 'duplicate-failed',
      heading: '4. Failed, Pending & Duplicate Payments',
      paragraphs: [
        'If an amount is debited from your bank/UPI/card account for a failed or unconfirmed transaction, or if a duplicate payment is captured for the same invoice or quotation, the excess/failed amount is automatically reconciled and refunded back to the original payment method upon verification with Cashfree Payments.',
      ],
    },
    {
      id: 'refund-timeline',
      heading: '5. Refund Processing Method & Timeline',
      paragraphs: [
        'All approved refunds are processed exclusively back to the original payment method through Cashfree Payments (we do not issue cash refunds). Once approved by our finance team, refunds are initiated within 3 business days and typically reflect in your account within 5 to 7 business days depending on your bank or card issuer.',
        'Every initiated refund is tracked transparently under Payments/Refunds with a corresponding reference ID and updated invoice status.',
      ],
    },
    {
      id: 'how-to-request',
      heading: '6. How to Request a Refund or Dispute',
      paragraphs: [
        `To request a cancellation or refund, open a Support Ticket inside your Customer Portal (category: Billing) or email ${email} with your Quotation Number, Invoice Number, Payment Reference ID, and reason for the request. Our team reviews all billing requests within 2 business days.`,
      ],
    },
  ];

  return (
    <LegalShell
      eyebrow="Legal"
      title="Refund & Cancellation Policy"
      description={`Refund and cancellation guidelines for custom digital services, milestone payments, and Cashfree transactions processed by ${company}.`}
      lastUpdated="December 20, 2026"
      sections={sections}
    />
  );
}
