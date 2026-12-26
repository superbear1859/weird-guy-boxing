# Weird Guy Boxing — Hydraulic Boxing Bots

A Punch-Out!!-inspired tabletop boxing game featuring **Robo-Boxer**, **Kangaroo-Bot**, ten weird DIY hydraulic lab challengers, and **The Weird Guy** himself piloting a hydraulic mech across **3 Arena Levels**, where every fighter has a signature **Strong Against** resistance and **Weak Against** counter weakness.

## 3 Arena Levels & 13-Fighter Roster
- **Level 1 — Garage Workbench (Minor Circuit)**:
  1. **Toast-O-Tron** — 🛡 Strong vs Raw Jabs • ⚡ Weak vs Uppercuts & Hammer Slams
  2. **Plunger-Pal** — 🛡 Strong vs Uppercuts & Raw Hammers • ⚡ Weak vs Quick Jabs & Body Hooks
  3. **Sponge-Slinger** — 🛡 Strong vs Hydro-Supers & Raw Hammers • ⚡ Weak vs Body Hooks & Uppercuts
  4. **Drill-Bit** — 🛡 Strong vs Raw Jabs & Body Hooks • ⚡ Weak vs Uppercuts & Dodge Counters
- **Level 2 — Breakroom Counter (Major Circuit)**:
  5. **Blender-Bruiser** — 🛡 Strong vs Raw Jabs & Body Hooks • ⚡ Weak vs Dodge Counters & Hammer Slams
  6. **Claw-Cruncher** — 🛡 Strong vs Guard Chip (0 chip!) & Raw Jabs • ⚡ Weak vs Body Hooks & Hammer Slams
  7. **Magnet-Head** — 🛡 Strong vs Uppercuts & Raw Hammers • ⚡ Weak vs Fast Jabs & Body Hooks
  8. **Espresso-Bot** — 🛡 Strong vs Raw Uppercuts & Hooks • ⚡ Weak vs Jabs & Hammer Slams
- **Level 3 — High-PSI Lab Arena (World Circuit)**:
  9. **Gumball-Bot** — 🛡 Strong vs Raw Jabs & Raw Hammers • ⚡ Weak vs Body Hooks & Dodge Counters
  10. **Official Kit Rival** — **Robo-Boxer** (🛡 Strong vs 3+ Jabs & Raw Hooks • ⚡ Weak vs Counters & Hammers) or **Kangaroo-Bot** (🛡 Strong vs Raw Uppercuts & Hooks • ⚡ Weak vs Jabs & Hammer Slams)
  11. **Weird Guy Mech** *(Piloted Mech Boss — from [Weird Guy Comics](https://superbear1859.github.io/weird-guy-comics))* — 🛡 Strong vs Raw Jabs & Uppercuts • ⚡ Weak vs Body Hooks, Hammer Slams & Counters
  12. **Pressure-King MK-IX** *(Grand Champion)* — 🛡 Strong vs Raw Jabs, Uppercuts & Hooks • ⚡ Weak vs Counters, Hammer Slams & Hydro-Supers

## Features
- **6 Distinct Attack Types**:
  1. **Jab**: Fast high punch that interrupts windups and chains combos.
  2. **Body Hook**: Low waist-shot that **bypasses high Block** and **drains opponent Hydraulic Pressure**.
  3. **Uppercut**: Heavy rising strike that cracks Block and triggers guard-break counters.
  4. **Overhead Hammer Slam**: Two-fisted **armor-piercing** smash that breaks right through bot resistances and crushes Block.
  5. **3-Hit Piston Flurry**: Automatically triggers when you press **Jab** immediately after a **Perfect Dodge**!
  6. **Hydro-Super**: At 100% Hydraulic Pressure, press Uppercut to unleash an instant Head-Pop super strike.
- **1P Arcade Circuit (3 Levels • 12 Bouts)**: Climb all 12 bouts (4 per Arena Level) or click any bout on the Circuit Ladder to jump straight to any level.
- **2P Local Versus**: All 13 fighters, all 13 swappable heads/cockpits, and all 3 arena venues unlocked right away on a shared keyboard.
- **Interchangeable Head-Swapper**: Mix and match any of the 13 heads—including Weird Guy's glass mech cockpit—onto any chassis, complete with custom Head-Pop gags and Reset Characters / Stock Head controls.
- **Official Post-Bout Scorecard**: Tracks and compares Landed/Thrown accuracy, Damage Dealt, Counters & Weakness Crits, Best Combo, Perfect Dodges & Blocks, PSI Drained, Guard Cracks, and per-move hit breakdown at the end of every bout.
- **Procedural Web Audio SFX Engine**: Synthesized punch impacts, whiff whooshes, counter pings, weakness crit stings, rising combo milestone chimes, Hydro-Super ready turbine chime, character-specific AI taunts, 10-second countdown ticks, FIGHT! brass horn, mechanical scoreboard flip clacks, unlock fanfares, and custom head-pop gags for all 13 heads.
- **Hybrid Head-Pop Scoring**: Drain Chassis HP or land an unblocked full-pressure **Hydro-Super Uppercut** to snap your opponent's head backward (+1 on the mechanical flip scoreboard). First to **3 Head-Pops (TKO)** or most points across 3 rounds wins.

## Controls
| Action | Player 1 (and 1P Mode) | Player 2 (2P Versus) |
| --- | --- | --- |
| **Dodge (Lean Back)** | `A` *(or `←` in 1P)* | `→` or `L` |
| **Block (Hold High)** | `S` *(or `↓` in 1P)* | `↓` or `K` |
| **Jab / 3-Hit Piston Flurry** | `D` *(or `→` in 1P — Jab right after Perfect Dodge = Flurry!)* | `←` or `J` |
| **Body Hook (Low • PSI Drain)** | `E` *(or `Z` in 1P)* | `U` or `,` |
| **Uppercut / Hydro-Super** | `W` *(or `↑` in 1P)* | `↑` or `I` |
| **Overhead Hammer Slam (Pierce)** | `Q` *(or `X` in 1P)* | `O` or `.` |

## Development & GitHub Pages
```bash
npm install
npm run dev
npm run build
```
Pushing to `main` deploys automatically via `.github/workflows/deploy.yml`.
