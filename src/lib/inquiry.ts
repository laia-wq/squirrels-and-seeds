import { supabase } from './supabase';

// A nonprofit asking to talk first (the form at the bottom of the public home page).
// It goes to the database through submit_inquiry(), which checks it and limits how often one address can send.

export type InquiryInput = {
  name: string;
  organization: string;
  email: string;
  phone: string;
  what: string;
  track: string;
  questions: string;
  time: string;
  /** A hidden field that people never see. Bots fill it in, and then nothing is saved. */
  website: string;
};

/** Sends the message. The error's text is safe to show when it is a "try again later" message. */
export async function sendInquiry(i: InquiryInput): Promise<void> {
  const { error } = await supabase.rpc('submit_inquiry', {
    p_name: i.name,
    p_org: i.organization,
    p_email: i.email,
    p_phone: i.phone || null,
    p_what: i.what || null,
    p_track: i.track || null,
    p_questions: i.questions || null,
    p_time: i.time || null,
    p_website: i.website || null,
  });
  if (error) {
    let friendly = 'Something went wrong. Please try again, or use one of the other ways to reach me.';
    if (error.code === '53400') friendly = error.message; // the "too many messages" limit
    else if (error.code === '23514') friendly = 'Please check that your email address is complete, then try again.'; // the database turned down a value
    else if (!error.code) friendly = "I couldn't reach the server. Please check your connection and try again, or use one of the other ways to reach me."; // no answer at all
    throw new Error(friendly);
  }
}
