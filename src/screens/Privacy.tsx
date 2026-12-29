import { contact } from '../lib/contact';

// A short, plain page linked from the bottom of the home page. It covers photo and voice entry, the one place where
// what a person types, says or photographs leaves the app for another service.
export function Privacy() {
  return (
    <main className="privacy">
      <a className="privacy-back" href="/">
        ← Back
      </a>
      <h1>Privacy</h1>

      <h2>Photo and voice entry</h2>
      <p>
        Photo and voice entry is optional. When you use it, a photo of an item, or a sentence you type or say, is sent to our own AI server to suggest which items came in or went out, along with
        the details you mention (for example who gave it, a best-before date, a shelf).
      </p>
      <ul>
        <li>The app does not save the photo or the sentence.</li>
        <li>We also send the names of your organization’s items, so the suggestion can match them.</li>
        <li>
          If you say or type a donor’s name in the sentence, that name goes with it. Donor contact details, your donor list and stock counts are never sent.
        </li>
        <li>
          When giving out, only items, amounts and a short reference (initials or a case number) are kept. Please don’t say names; anything that looks like a name is dropped.
        </li>
        <li>The server is reached through Cloudflare, which carries the data in transit.</li>
        <li>
          If you speak, your browser’s own speech service (Google in Chrome, Microsoft in Edge, Apple in Safari) receives the audio and turns it into text first. Only the text is sent on to us.
        </li>
        <li>You always check the suggestion before anything is added.</li>
      </ul>

      <h2>Questions</h2>
      <p>
        Write to <a href={`mailto:${contact.email}`}>{contact.email}</a>.
      </p>
    </main>
  );
}
