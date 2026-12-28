# Weird Guy Boxing — Hydraulic Boxing Bots

A Punch-Out!!-inspired tabletop boxing game featuring **Robo-Boxer**, **Kangaroo-Bot**, thirteen weird DIY hydraulic lab challengers, and **The Weird Guy** himself piloting a hydraulic mech across **3 Arena Levels**—with strict **Blue (Left) vs Orange (Right)** corner colors, **8 distinct attack types**, and signature **Strong Against / Weak Against** traits on every bot.

## 3 Arena Levels & 16-Fighter Roster (15-Bout Circuit)
- **Level 1 — Garage Workbench (Minor Circuit)**:
  1. **Toast-O-Tron** — 🛡 Strong vs Raw Jabs • ⚡ Weak vs Uppercuts & Hammer Slams
  2. **Plunger-Pal** — 🛡 Strong vs Uppercuts & Raw Hammers • ⚡ Weak vs Quick Jabs & Body Hooks
  3. **Cactus-Jack** *(NEW)* — 🛡 Strong vs Raw Jabs (2-HP Thorn Recoil!) • ⚡ Weak vs Body Hooks & Hydro-Sweeps
  4. **Sponge-Slinger** — 🛡 Strong vs Hydro-Supers & Raw Hammers • ⚡ Weak vs Body Hooks & Uppercuts
  5. **Drill-Bit** — 🛡 Strong vs Raw Jabs & Body Hooks • ⚡ Weak vs Uppercuts & Dodge Counters
- **Level 2 — Breakroom Counter (Major Circuit)**:
  6. **Blender-Bruiser** — 🛡 Strong vs Raw Jabs & Body Hooks • ⚡ Weak vs Dodge Counters & Hammer Slams
  7. **Lamp-Champ** *(NEW)* — 🛡 Strong vs Hammer Slams (100-Watt Glare!) • ⚡ Weak vs Piston Crosses & Body Hooks
  8. **Claw-Cruncher** — 🛡 Strong vs Guard Chip (0 chip!) & Raw Jabs • ⚡ Weak vs Body Hooks & Hammer Slams
  9. **Magnet-Head** — 🛡 Strong vs Uppercuts & Raw Hammers • ⚡ Weak vs Fast Jabs & Body Hooks
  10. **Espresso-Bot** — 🛡 Strong vs Raw Uppercuts & Hooks • ⚡ Weak vs Jabs & Hammer Slams
- **Level 3 — High-PSI Lab Arena (World Circuit)**:
  11. **Gumball-Bot** — 🛡 Strong vs Raw Jabs & Raw Hammers • ⚡ Weak vs Body Hooks & Dodge Counters
  12. **Microwave-Mike** *(NEW)* — 🛡 Strong vs Body Hooks & Hydro-Supers • ⚡ Weak vs Hammer Slams & Piston Crosses
  13. **Official Kit Rival** — **Robo-Boxer** (🛡 Strong vs 3+ Jabs & Raw Hooks • ⚡ Weak vs Counters & Hammers) or **Kangaroo-Bot** (🛡 Strong vs Raw Uppercuts & Hooks • ⚡ Weak vs Jabs & Hammer Slams)
  14. **Weird Guy Mech** *(Piloted Mech Boss — from [Weird Guy Comics](https://superbear1859.github.io/weird-guy-comics))* — 🛡 Strong vs Raw Jabs & Uppercuts • ⚡ Weak vs Body Hooks, Hammer Slams & Counters
  15. **Pressure-King MK-IX** *(Grand Champion)* — 🛡 Strong vs Raw Jabs, Uppercuts & Hooks • ⚡ Weak vs Counters, Hammer Slams & Hydro-Supers

## Features
- **8 Distinct Attack Types**:
  1. **Jab**: Fast high punch that chains combos.
  2. **Body Hook**: Low waist-shot that **bypasses high Block** and **drains opponent Hydraulic Pressure**.
  3. **Piston Cross** *(NEW)*: High-velocity hydraulic jet straight that **interrupts opponent windups** for **1.5× INTERRUPT!** bonus damage and stun.
  4. **Hydro-Sweep** *(NEW)*: Wide sweeping hydraulic whip that **goes right through Blocks** (**1.2× `GUARD SWEEP!`** bonus damage & stun), countered by Dodging.
  5. **Uppercut**: Heavy rising strike that cracks Block and triggers guard-break counters.
  6. **Overhead Hammer Slam**: Two-fisted **armor-piercing** smash that breaks right through bot resistances and crushes Block.
  7. **3-Hit Piston Flurry**: Automatically triggers when you press **Jab** immediately after a **Perfect Dodge**!
  8. **Hydro-Super**: At 100% Hydraulic Pressure, press Uppercut to unleash an instant Head-Pop super strike.
- **Perfect Dodge Lock-On**: Landing a **Perfect Dodge** guarantees your **next attack cannot be dodged** by your opponent—even slow heavy strikes like Uppercuts, Hammer Slams, and Hydro-Supers punch straight through enemy dodges!
- **Strict Blue vs Orange Corners**: The bot on the **left** always fights in **Cobalt Blue** (chassis, gloves, hydraulic tubes, handheld controller, ring corner post, HUD, and scoreboard) and the bot on the **right** always fights in **Vibrant Orange**.
- **1P Arcade Circuit (3 Levels • 15 Bouts)**: Climb all 15 bouts (5 per Arena Level) or click any bout on the Circuit Ladder—switching fighters preserves your level progress.
- **2P Local Versus**: All 16 fighters, all 16 swappable heads/cockpits, and all 3 arena venues unlocked right away on a shared keyboard.
- **🌐 Online 2P (WebRTC Room Code / Invite Link)**: Create a 4-letter private room or open a `?room=XXXX` invite link to battle a friend online directly from GitHub Pages—with live-synced Fighter Select & Head-Swapper, ping indicator, mirrored SFX, synced Official Bout Stats, and Rematch voting (both players use comfortable 1P controls on their own device).
- **Interchangeable Head-Swapper**: Mix and match any of the 16 heads—including Weird Guy's glass mech cockpit—onto any chassis, complete with custom Head-Pop gags and Reset Characters / Stock Head controls.
- **Official Post-Bout Scorecard**: Tracks accuracy, Damage Dealt, Counters & Weakness Crits, Best Combo, Perfect Dodges & Blocks, PSI Drained, Guard Cracks, and per-move hit breakdown across all 8 attack types.
- **Procedural Web Audio SFX Engine**: Synthesized punch impacts, whiff whooshes, counter pings, weakness crit stings, rising combo milestone chimes, Hydro-Super ready turbine chime, character-specific AI taunts, 10-second countdown ticks, FIGHT! brass horn, mechanical scoreboard flip clacks, unlock fanfares, and custom head-pop gags for all 16 heads.
- **Hybrid Head-Pop Scoring**: Drain Chassis HP or land an unblocked full-pressure **Hydro-Super Uppercut** to snap your opponent's head backward (+1 on the mechanical flip scoreboard). First to **3 Head-Pops (TKO)** or most points across 3 rounds wins.

## Controls
| Action | Player 1 — Blue Corner (and 1P Mode) | Player 2 — Orange Corner (2P Versus) |
| --- | --- | --- |
| **Dodge (Lean Back)** | `A` *(or `←` in 1P)* | `→` or `L` |
| **Block (Hold High)** | `S` *(or `↓` in 1P)* | `↓` or `K` |
| **Jab / 3-Hit Piston Flurry** | `D` *(or `→` in 1P — Jab right after Perfect Dodge = Flurry!)* | `←` or `J` |
| **Body Hook (Low • PSI Drain)** | `E` *(or `Z` in 1P)* | `U`, `,`, or `Numpad 1` |
| **Piston Cross (Interrupt)** | `R` *(or `C` in 1P)* | `P`, `/`, or `Numpad 3` |
| **Hydro-Sweep (Bypass Block)** | `F` *(or `V` in 1P)* | `;`, `N`, or `Numpad 0` |
| **Uppercut / Hydro-Super** | `W` *(or `↑` in 1P)* | `↑` or `I` |
| **Overhead Hammer Slam (Pierce)** | `Q` *(or `X` in 1P)* | `O`, `.`, or `Numpad 2` |
| **Pause / Resume Match** | `⏸ Pause` button, `Esc`, or `P` *(in 1P)* | `⏸ Pause` button or `Esc` |

## Development & GitHub Pages
```bash
npm install
npm run dev
npm run build
npm run sim:report   # Re-simulates ELO, playstyles & Bot×Style H2H -> refreshes src/scoutData.ts and public/rankings.html
```
Pushing to `main` deploys both the game (`index.html`) and the live Bot Rankings & Head-to-Head page (`rankings.html`) automatically via `.github/workflows/deploy.yml`.
