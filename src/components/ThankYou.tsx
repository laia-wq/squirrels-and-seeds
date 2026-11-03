import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { thankYouText, giftPhrase, type GiftItem } from '../lib/thankYou';
import { Modal, useToast } from './ui';

// One thank-you for everywhere it is needed: after a donation is saved, and from a supporter's page.
// It starts as a warm draft that names what was given. Staff edit it, then copy it, send it by email
// or print it with a receipt that has the same message on a tear-off slip.
export function ThankYouModal(props: {
  organization: string;
  donor: string;
  gifts: GiftItem[];
  used?: GiftItem[];
  // When known, the donor's saved email (staff only) is filled in for "Open in email"
  partyId?: string;
  when?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState(() => thankYouText({ organization: props.organization, donor: props.donor, gifts: props.gifts, used: props.used }));
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (!props.partyId) return;
    void supabase
      .from('party_contacts')
      .select('email')
      .eq('party_id', props.partyId)
      .maybeSingle()
      .then(({ data }) => setEmail((data?.email as string | null) ?? ''));
  }, [props.partyId]);

  return (
    <Modal title="Say thank you" onClose={props.onClose}>
      <label htmlFor="ty-text">Change anything you like</label>
      <textarea id="ty-text" rows={11} value={text} onChange={(e) => setText(e.target.value)} />
      <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button
          className="btn"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => toast('Copied'),
              () => toast('Could not copy'),
            )
          }
        >
          Copy
        </button>
        {email && (
          <a
            className="btn alt"
            href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Thank you from ${props.organization}`)}&body=${encodeURIComponent(text)}`}
          >
            Open in email
          </a>
        )}
        <button
          className="btn alt"
          onClick={() =>
            printReceipt({
              organization: props.organization,
              when: props.when ?? new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }),
              donor: props.donor,
              rows: props.gifts.map(giftPhrase),
              message: text,
            })
          }
        >
          Print with receipt
        </button>
        <button className="btn alt" onClick={props.onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export interface ReceiptData {
  organization: string;
  when: string;
  donor: string;
  rows: string[];
  message: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

// A paper acknowledgment with the thank-you on a tear-off slip. It lists what was given and never puts a
// dollar value on it.
export function printReceipt(r: ReceiptData) {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return;
  const items = r.rows.map((x) => `<li>${esc(x)}</li>`).join('');
  const message = esc(r.message).replace(/\n/g, '<br>');
  w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Donation receipt</title>
<style>
  body { font: 16px/1.5 Georgia, serif; color: #1b2a22; margin: 40px; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  .muted { color: #586458; margin: 0 0 18px; }
  ul { padding-left: 20px; }
  .fine { font-size: 13px; color: #586458; margin-top: 18px; }
  .tear { margin: 34px 0 14px; border-top: 2px dashed #888; text-align: center; font-size: 12px; color: #888; padding-top: 4px; }
  .stub { border: 1.5px solid #1b2a22; border-radius: 10px; padding: 16px 20px; font-size: 15px; }
</style></head><body>
<h1>${esc(r.organization)}</h1>
<p class="muted">Donation received on ${esc(r.when)}${r.donor ? ` from ${esc(r.donor)}` : ''}</p>
<ul>${items}</ul>
<p class="fine">This is an acknowledgment of your gift and is not an official tax receipt.</p>
<div class="tear">cut or tear here</div>
<div class="stub">${message}</div>
<script>window.onload = function () { window.print(); };</script>
</body></html>`);
  w.document.close();
}
