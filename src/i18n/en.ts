// All user-facing wording lives here so it can be adapted per organization
// (see org_settings.give_out_label / recipient_noun) and translated later.
export const en = {
  appName: 'Squirrels & Seeds',
  nav: {
    home: 'Home',
    inventory: 'Inventory',
    map: 'Map',
    receive: 'Receive',
    needs: 'Needs & drives',
    history: 'History',
    givelog: 'Give-out log',
    supporters: 'Supporters',
    team: 'Team',
    settings: 'Settings',
  },
  login: {
    title: 'Welcome back',
    lead: 'Enter your email and we will email you a code to sign in. New here? The same code sets up your account. No password needed.',
    email: 'Email address',
    send: 'Send sign-in link',
    sent: "Check your email for a message called “Your sign-in code,” then type the code below. If it's not there after a minute, look in your spam folder.",
  },
  onboarding: {
    title: 'Set up your organization',
    lead: 'What is your organization called? You can change this later.',
    name: 'Organization name',
    create: 'Create organization',
  },
  home: {
    greeting: (name: string, hour: number = new Date().getHours()) => {
      const part = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      return name ? `${part}, ${name}` : part;
    },
    // For the public demo: addressed to whoever the link was made for.
    demoGreeting: (name: string, hour: number = new Date().getHours()) => {
      const part = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
      return `${part}${name ? ` ${name}` : ''}, I hope you like my tool!`;
    },
    demoBar: 'Live demo with made-up example data. Look around freely: nothing you do here is saved.',
    lead: 'Today at a glance',
    comingSoon: 'This screen arrives in the next phase.',
  },
  signOut: 'Sign out',
  theme: 'Switch light / dark',
} as const;

export type Strings = typeof en;
