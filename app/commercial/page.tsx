import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CommercialVisit, WhatsAppContact } from "./measurement";
import styles from "./page.module.css";

const title = "Multirrupt Commercial | Independent Commercial Consulting";
const description = "Private commercial consulting with Michael Oliphant. Commercial strategy, website development, narrative intelligence, advertising and implementation.";
const canonical = "https://www.multirrupt.ai/commercial";
const portrait = "https://www.multirrupt.ai/MichaelO2a.webp";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical },
  openGraph: {
    title, description, url: canonical, type: "website", siteName: "Multirrupt",
    images: [{ url: portrait, width: 625, height: 692, alt: "Michael Oliphant" }],
  },
  twitter: { card: "summary_large_image", title, description, images: [portrait] },
};

const capabilities = [
  "Commercial strategy and opportunity development",
  "Website analysis and reconstruction",
  "Brand positioning and commercial messaging",
  "Advertising strategy and campaign development",
  "Creative development and copywriting",
  "Email marketing and customer acquisition",
  "Sales process development",
  "Technology and AI integration",
  "Commercial performance analysis",
];

export default function CommercialPage() {
  return (
    <div className={styles.page}>
      <CommercialVisit />
      <header className={styles.header}>
        <Link href="/" aria-label="Multirrupt home">Multirrupt</Link>
      </header>
      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="commercial-title">
          <div>
            <h1 id="commercial-title">Multirrupt<br /><em>Commercial</em></h1>
            <p className={styles.subtitle}>Independent commercial intelligence, strategy and implementation.</p>
            <p>Sometimes the most valuable thing you can bring to a business is a fresh perspective from someone with the experience and capability to act on it.</p>
            <a className={styles.jump} href="#conversation">Start with a conversation <span aria-hidden="true">↘</span></a>
          </div>
          <figure className={styles.portrait}>
            <Image src="/MichaelO2a.webp" alt="Michael Oliphant" width={625} height={692}
              sizes="(max-width: 720px) 90vw, (max-width: 1150px) 40vw, 444px" preload />
            <figcaption>Michael Oliphant <span>Founder, Multirrupt</span></figcaption>
          </figure>
        </section>
        <div className={styles.intro}>
          <p>Multirrupt Commercial is a private consulting practice working with businesses to identify commercial opportunities, resolve communication problems and develop more effective ways of reaching, engaging and acquiring customers.</p>
          <p>Led by Michael Oliphant, founder of Multirrupt Narrative Intelligence, the practice brings together decades of commercial, creative and technical experience, supported by proprietary narrative intelligence technology.</p>
        </div>
        <section className={styles.section} aria-labelledby="assessment">
          <h2 id="assessment">From assessment to implementation</h2>
          <div>
            <p>Commercial problems rarely exist in isolation. Advertising, website performance, customer engagement and sales processes are often far more interconnected than they initially appear.</p>
            <p>Our work can extend across:</p>
            <ul className={styles.capabilities}>
              {capabilities.map((capability) => <li key={capability}>{capability}</li>)}
            </ul>
            <p>These capabilities are applied according to the needs of your business, rather than as predetermined service packages.</p>
          </div>
        </section>
        <section className={styles.section} aria-labelledby="relationship">
          <h2 id="relationship">A different working relationship</h2>
          <div>
            <p>You work directly with Michael, from the initial assessment through to project delivery.</p>
            <p>Engagements are individually conceived, with clearly agreed objectives, deliverables and commercial terms.</p>
            <p>Where an ongoing relationship is appropriate, we establish a programme of work supported by regular progress reports, performance reviews and strategic recommendations.</p>
            <p>The practice operates remotely, with consultations conducted by telephone or video and straightforward day-to-day communication.</p>
          </div>
        </section>
        <section id="conversation" className={styles.conversation} aria-labelledby="conversation-title">
          <h2 id="conversation-title">Start with a conversation</h2>
          <div>
            <p>The first step is simply to establish whether there is something worthwhile we could do together.</p>
            <p>Tell me a little about your business, what you&apos;re looking to achieve or where things aren&apos;t working quite as well as you&apos;d like.</p>
            <p>We can take it from there.</p>
            <p className={styles.signature}><strong>Michael Oliphant</strong><br />Founder, Multirrupt</p>
            <WhatsAppContact />
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <Link href="/">Multirrupt</Link>
        <em>Powered by Multirrupt Narrative Intelligence.</em>
      </footer>
    </div>
  );
}
