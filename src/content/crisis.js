// Finds words that may mean someone is in danger, so we can show emergency help and mark the chat urgent.
// This is a simple word check. It will miss some people and flag others by mistake, so the app never
// hides anything because of it, and never tells the person they have been "detected".
const PATTERNS = [
  /\bsuicid/, /\bkill(ing)? (my ?self|me|him ?self|her ?self)\b/, /\bend(ing)? (my|this|it) (own )?(life|all)\b/, /\bend(ing)? it all\b/,
  /\b(want|wanna|going|ready|better|rather|wish) (to |i |i was |i were |if i )*(die|dead|died)\b/,
  /\b(hurt|harm|cut|cutting|hang|hanging|poison|shoot|drown)(ing)? my ?self\b/,
  /\btake my (own )?life\b/, /\b(no|not any) reason to live\b/, /\b(don'?t|dont|do not|not) (want|wanna) (to )?(live|be alive|wake up)\b/,
  /\b(tired|tire) (of|with|to) (life|live|living|this life)\b/, /\blife (is )?(not|no|nah|ain'?t) worth\b/,
  /\bbetter off (dead|without me)\b/, /\boverdos/, /\b(raped?|raping)\b/, /\b(going to|will|gonna|want to|trying to) kill\b/,
  /\b(drank|drink|drinking|took|swallow(ed)?) (the |some |rat )*(poison|bleach|chlorine|chloride|caustic soda)\b/,
];
export function soundsUrgent(text) {
  const t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  return PATTERNS.some((p) => p.test(t));
}
