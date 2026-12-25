// Starter referral list, gathered from public web listings in December 2026.
// Nobody has phoned these numbers for this project, so none has a confirmed date.
// Only the strongest listings are published, and the app labels them "not yet confirmed".
// The rest are drafts that only admins see, until someone calls and checks them.
export const KINDS = {
  emergency: 'Emergency',
  helpline: 'Helpline',
  clinic: 'Hospital or clinic',
  counselor: 'Counselor',
  group: 'Support group',
};

export const COUNTIES = ['All Liberia', 'Bomi', 'Bong', 'Gbarpolu', 'Grand Bassa', 'Grand Cape Mount', 'Grand Gedeh',
  'Grand Kru', 'Lofa', 'Margibi', 'Maryland', 'Montserrado', 'Nimba', 'River Cess', 'River Gee', 'Sinoe'];

export const REFERRALS = [
  {
    name: 'Police and emergency', kind: 'emergency', county: 'All Liberia', phone: '911', published: true,
    about: 'Call if you or someone else is in danger right now. The line does not always answer. Do not wait: also get a person near you to help.',
    source: 'US State Department travel advisory for Liberia, and other emergency number lists. The advisory warns that calls may not be answered.',
  },
  {
    name: 'Ambulance', kind: 'emergency', county: 'All Liberia', phone: '5888', published: true,
    about: 'An ambulance may be slow or may not come. If someone could die, take them to the nearest hospital any way you can.',
    source: 'US State Department travel advisory for Liberia. Another travel guide lists 4455, so check which one works.',
  },
  {
    name: 'Domestic violence hotline', kind: 'helpline', county: 'All Liberia', phone: '116', published: true,
    about: 'Free to call. For anyone being hurt or threatened at home.',
    source: 'US State Department travel advisory for Liberia.',
  },
  {
    name: 'E. S. Grant Mental Health Hospital', kind: 'clinic', county: 'Montserrado', published: true,
    address: 'Ask JFK Medical Center, 21st Street, Sinkor, Monrovia, for the way to E. S. Grant',
    about: 'The main hospital in Liberia for mental illness and for problems with alcohol and drugs. Part of JFK Medical Center.',
    source: 'jfkmc.gov.lr. Listings disagree on the address: JFK says 21st Street, Sinkor; Wikipedia says Du Port Road, Paynesville. Find out which is right.',
  },
  {
    name: 'JFK Medical Center, main line', kind: 'clinic', county: 'Montserrado', phone: '+231 886 422 004', published: false,
    address: '21st Street, Sinkor, Monrovia', about: 'General hospital line. Ask for mental health or E. S. Grant.',
    source: 'JFK staff profile page, which also lists 770 459 386. Not confirmed as a public line.',
  },
  {
    name: 'Rebecca Blamo mental health helpline', kind: 'helpline', county: 'All Liberia', phone: '+231 880 444 158', published: false,
    hours: 'Monday, Wednesday and Friday, 9 am to 12 noon', about: 'Someone to listen and give information. Not medical treatment.',
    source: 'FrontPageAfrica news article, about 2025. Also lists +231 779 444 154.',
  },
  {
    name: 'Mental Care Liberia', kind: 'helpline', county: 'Montserrado', phone: '+231 770 381 753', published: false,
    about: 'Mental health organization.', source: 'liberiadisabilityalliance.org contact page, undated.',
  },
  {
    name: 'Mental Crisis Helpline', kind: 'helpline', county: 'All Liberia', phone: '+231 775 877 777', published: false,
    about: 'Suicide and distress line.', source: 'Sleepless in Monrovia blog, undated.',
  },
  {
    name: 'Lifeline Liberia', kind: 'helpline', county: 'All Liberia', phone: '6534308', published: false,
    about: 'Suicide line.', source: 'Old international lists. Likely out of service: the number is not in the current format.',
  },
  {
    name: 'Carter Center Mental Health Program', kind: 'helpline', county: 'All Liberia', phone: '+231 886 520 037', published: false,
    hours: 'Monday to Friday, 9 am to 5 pm', about: 'Trains mental health clinicians across Liberia. Ask them for the clinician nearest to each county.',
    source: 'progress.guide, a third-party site. Not confirmed with the Carter Center.',
  },
];
