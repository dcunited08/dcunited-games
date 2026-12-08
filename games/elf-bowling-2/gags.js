// Data-driven slapstick gag system for Elves in Paradise: Elf Bowling 2.
// Loads ./gags.json via fetch on static HTTP / GitHub Pages with a complete
// inline fallback (DEFAULT_GAGS) for offline resilience and deterministic unit tests.

export const DEFAULT_GAGS = {
  round_intro_signs: {
    '1': 'ROUND 1\nSMOOTH SAILING',
    '2': 'ROUND 2\nROUGH WATERS',
    '3': 'ROUND 3\nHURRICANE NSTORM',
  },
  multiplier_signs: {
    '2': 'Double Points, Baby!',
    '3': 'Triple Points, Daddy-O',
  },
  protest_signs: [
    'I SURVIVED ELF BOWLING 1999',
    'HIGHER WAGES, LOWER URINALS',
    'LESS FISH IN THE CAFETERIA',
    "DON'T MAKE ME CALL MY LAWYER!",
  ],
  elf_variants: [
    {
      id: 'standard',
      weight: 0.7,
      skin_hex: '#F6C8B0',
      overlay: null,
      description: 'Classic pointy-eared elf in team-colored (or 2x/3x yellow) briefs.',
    },
    {
      id: 'sunburned',
      weight: 0.12,
      skin_hex: '#E05A47',
      overlay: null,
      description: 'Bright red sunburned elf with a pained expression.',
    },
    {
      id: 'hairy',
      weight: 0.1,
      skin_hex: '#F6C8B0',
      overlay: 'thick_body_hair',
      description: 'Elf covered in comically thick dark chest and back hair.',
    },
    {
      id: 'censored',
      weight: 0.08,
      skin_hex: '#F6C8B0',
      overlay: 'pixelated_censor_bar',
      description: 'Swimsuit snaps off during launch, revealing a pixelated censor bar over his backside while retaining team color on his minimap dot.',
    },
  ],
  pre_launch_idle_gags: [
    {
      id: 'hula_hoop',
      prop: 'green_hula_hoop',
      duration_ms: 2200,
      quip: null,
      description: 'Elf spins a bright green hula hoop around his waist.',
    },
    {
      id: 'flip_phone',
      prop: 'flip_phone',
      duration_ms: 2600,
      quip: 'Buy! Buy! Sell! Sell! Sell! Buy! Buy!',
      description: 'Elf answers a ringing flip phone and frantically trades stocks.',
    },
    {
      id: 'boombox',
      prop: 'boombox_and_mic',
      duration_ms: 2400,
      quip: 'Tiny bubbles...',
      description: 'Elf holds a boombox and croons into a microphone.',
    },
    {
      id: 'toilet',
      prop: 'porcelain_toilet',
      duration_ms: 2500,
      quip: 'Hey, a little privacy here!',
      description: 'Elf rises on the elevator sitting on a white toilet reading a magazine.',
    },
    {
      id: 'dance_chant',
      prop: null,
      duration_ms: 2400,
      quip: 'Who let the elf out? Booyah! Booyah!',
      description: 'Elf dances in place on the launch circle.',
    },
    {
      id: 'lei_joke',
      prop: 'flower_lei',
      duration_ms: 2400,
      quip: "Hey Kringle, I got lei'd... twice!",
      description: 'Elf wears a tropical flower lei and laughs.',
    },
    {
      id: 'crabs_gag',
      prop: 'two_crabs',
      duration_ms: 2400,
      quip: 'Hey, I got crabs!',
      description: 'Elf giggles and pulls out two cartoon red crabs.',
    },
  ],
  random_interruptions: [
    {
      id: 'elevator_snag',
      probability: 0.04,
      forfeit_in_classic_chaos: false,
      duration_ms: 2000,
      description: 'Elevator poles stall halfway, stutter up and down, drop elf back into shaft, and lift a replacement.',
    },
    {
      id: 'falling_moai',
      probability: 0.03,
      forfeit_in_classic_chaos: true,
      duration_ms: 2600,
      quip: 'Hi there.',
      description: 'Giant Easter Island Moai statue whistles down, squashes elf, speaks in a deep voice, and is lifted away by a giant hand.',
    },
  ],
  launch_quips: [
    'Hey, want some crack?',
    'Are you looking at my butt?',
    "Who's your daddy?",
    'Go ahead, see if I care!',
    'Did you know your boss is reading your email?',
  ],
  landing_reactions: {
    short: [
      'This is embarrassing.',
      'Do I look fat in this suit?',
    ],
    score_100_200: [
      'I feel good!',
      'Oh yeah, baby!',
      'That was a good one!',
      'Welcome to Paradise!',
      "You've got a nice package!",
    ],
    score_300: [
      "Look at me, I'm on 3!",
      'Oh yeah, baby!',
    ],
    score_400: [
      "400! Don't push me!",
      'Whoa! Watch the sharks!',
    ],
    rare_fart_gag: {
      probability: 0.12,
      quip: 'Clear the deck!',
    },
  },
  collision_quips: [
    'Look out!',
    'Missed me!',
    'Wedgie!',
    'Hey, watch it!',
  ],
};

function pickFrom(list, rng) {
  const idx = Math.floor(rng() * list.length) % list.length;
  return list[idx];
}

export async function loadGagsData(fetchImpl = globalThis.fetch) {
  try {
    const res = await fetchImpl('./gags.json');
    if (!res || !res.ok) return DEFAULT_GAGS;
    const data = await res.json();
    if (!data || !Array.isArray(data.elf_variants)) return DEFAULT_GAGS;
    return data;
  } catch {
    return DEFAULT_GAGS;
  }
}

export function pickElfVariant(gagsData = DEFAULT_GAGS, rng = Math.random) {
  const variants = gagsData.elf_variants;
  let roll = rng();
  for (const v of variants) {
    roll -= v.weight;
    if (roll < 0) return v;
  }
  return variants[variants.length - 1];
}

export function rollRandomInterruption(gagsData = DEFAULT_GAGS, rng = Math.random) {
  let roll = rng();
  for (const item of gagsData.random_interruptions) {
    roll -= item.probability;
    if (roll < 0) return item;
  }
  return null;
}

export function rollPreLaunchGag(gagsData = DEFAULT_GAGS, rng = Math.random) {
  if (rng() >= 0.6) return null;

  if (rng() < 0.35) {
    return {
      kind: 'protest_sign',
      id: 'protest_sign',
      prop: 'protest_sign',
      text: pickFrom(gagsData.protest_signs, rng),
      quip: null,
      durationSec: 2.2,
    };
  }

  const gag = pickFrom(gagsData.pre_launch_idle_gags, rng);
  return {
    kind: 'idle_prop',
    id: gag.id,
    prop: gag.prop,
    text: null,
    quip: gag.quip,
    durationSec: (gag.duration_ms || 2400) / 1000,
  };
}

export function pickLaunchQuip(gagsData = DEFAULT_GAGS, rng = Math.random) {
  return pickFrom(gagsData.launch_quips, rng);
}

export function pickCollisionQuip(gagsData = DEFAULT_GAGS, rng = Math.random) {
  return pickFrom(gagsData.collision_quips, rng);
}

export function pickLandingReaction(gagsData = DEFAULT_GAGS, zonePoints = 0, rng = Math.random) {
  const reactions = gagsData.landing_reactions;
  if (rng() < reactions.rare_fart_gag.probability) {
    return {
      isFart: true,
      text: reactions.rare_fart_gag.quip,
    };
  }

  let pool;
  if (zonePoints >= 400) pool = reactions.score_400;
  else if (zonePoints >= 300) pool = reactions.score_300;
  else if (zonePoints >= 100) pool = reactions.score_100_200;
  else pool = reactions.short;

  return {
    isFart: false,
    text: pickFrom(pool, rng),
  };
}
