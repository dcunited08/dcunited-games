---
name: "Mint Tabletop"
description: "A crisp, playful light-mode design system for dcunited games—pairing a soft mint-white canvas and deep teal actions with tactile rounded cards and tabular score readouts."
---

## Overview

**Mint Tabletop** gives **dcunited games** the feel of a sunlit indie arcade and tabletop shelf: inviting, uncluttered, and instant to pick up. A soft mint-white surface lets crisp white game cards and custom illustrations stand out cleanly, while deep teal primary actions and coral highlights draw the eye to where you left off and your personal bests.

## Colors

The palette anchors on a deep **Teal** primary for primary play actions and active filters, paired with a **Coral** secondary for personal-best badges and streak highlights, and a **Mint-White** surface that keeps the hub airy across desktop and mobile.

```yaml
colors:
  accent: "#E11D48"
  light:
    primary: "#005C55"
    on-primary: "#FFFFFF"
    primary-container: "#0F766E"
    on-primary-container: "#A3FAEF"
    secondary: "#BA0035"
    on-secondary: "#FFFFFF"
    secondary-container: "#E21E49"
    on-secondary-container: "#FFFBFF"
    tertiary: "#7F4025"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#9C573A"
    on-tertiary-container: "#FFE5DB"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F4FBF8"
    on-background: "#161D1B"
    surface: "#F4FBF8"
    surface-dim: "#D4DCD9"
    surface-bright: "#F4FBF8"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EEF5F2"
    surface-container: "#E8EFEC"
    surface-container-high: "#E3EAE7"
    surface-container-highest: "#DDE4E1"
    on-surface: "#161D1B"
    surface-variant: "#D9E5E2"
    on-surface-variant: "#3E4947"
    outline: "#6E7977"
    outline-variant: "#BDC9C6"
    inverse-surface: "#2B3230"
    inverse-on-surface: "#EBF2EF"
    inverse-primary: "#80D5CB"
  dark:
    primary: "#80D5CB"
    on-primary: "#003733"
    primary-container: "#0F766E"
    on-primary-container: "#A3FAEF"
    secondary: "#FFB3B6"
    on-secondary: "#68001A"
    secondary-container: "#CC003C"
    on-secondary-container: "#FFDCDC"
    tertiary: "#FFB598"
    on-tertiary: "#552007"
    tertiary-container: "#9C573A"
    on-tertiary-container: "#FFE5DB"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#0E1513"
    on-background: "#DDE4E1"
    surface: "#0E1513"
    surface-dim: "#0E1513"
    surface-bright: "#343B39"
    surface-container-lowest: "#090F0E"
    surface-container-low: "#161D1B"
    surface-container: "#1A211F"
    surface-container-high: "#242B2A"
    surface-container-highest: "#2F3634"
    on-surface: "#DDE4E1"
    surface-variant: "#3E4947"
    on-surface-variant: "#BDC9C6"
    outline: "#889391"
    outline-variant: "#3E4947"
    inverse-surface: "#DDE4E1"
    inverse-on-surface: "#2B3230"
    inverse-primary: "#006A63"
```

## Typography

**Alatsi** brings a friendly, geometric arcade voice to the site title and game headings. **Instrument Sans** handles descriptions, filter chips, and buttons with high legibility at small sizes, while **Spline Sans Mono** renders high scores, streaks, and frame counts with crisp tabular alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Alatsi"
    fontSize: 40px
    fontWeight: 400
    lineHeight: 46px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Alatsi"
    fontSize: 30px
    fontWeight: 400
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Alatsi"
    fontSize: 28px
    fontWeight: 400
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Alatsi"
    fontSize: 22px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Alatsi"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop uses a centered **Fixed-Max-Width Grid** (up to `1024px`) with a 2-column game card grid so all 6 games sit in 3 balanced rows with zero orphan slots, topped by a compact 3-up **Jump back in** strip. Mobile uses a single-column **Fluid Grid** with a horizontal-scroll Jump back in strip so the full game catalog stays immediately reachable. Spacing follows a strict 4px/8px rhythm.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 20px
```

## Elevation & Depth

Cards sit on `surface-container-lowest` (`#FFFFFF`) above the `surface` (`#F4FBF8`) canvas, separated by a crisp 1px `outline-variant` (`#BDC9C6`) border and a subtle ambient lift on hover. The Jump back in strip uses `surface-container-low` (`#EEF5F2`) to group return-player stats without competing with the main game cards.

## Shapes

**Tactile Rounded** geometry pairs friendly `16px` (`lg`) card containers and `12px` (`md`) inner thumbnails with `9999px` (`full`) pill buttons and category chips.

```yaml
rounded:
  sm: 6px
  DEFAULT: 12px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel snappy and arcade-responsive: button presses and filter switches settle in `100ms`, while card hover lifts ease smoothly in `180ms` using `transform` and `opacity` only.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  card-hover:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, playful, and zero-fluff—every label tells you what the game is and how to start.
- **Capitalisation:** Sentence case for descriptions, subtitles, and filter labels; Title Case for game names.
- **Action labels:** Use clear verb phrases (`Play`, `Open puzzles`) pinned to the bottom of every card.
- **Numbers & scores:** Always format high scores, streaks, and counts with `tabular-nums` in `mono-md` / `mono-sm`.

## Implementation Notes

Shared CSS custom properties live in `games/shared.css` and are loaded by `index.html`, `games/logic/index.html`, `games/logic/logic.css`, and every individual game page with zero build step.
