# Weird Guy Boxing — Hydraulic Boxing Bots

A Punch-Out!!-inspired tabletop boxing game featuring **Robo-Boxer**, **Kangaroo-Bot**, and three weird DIY hydraulic lab challengers (**Toast-O-Tron**, **Plunger-Pal**, and **Claw-Cruncher**).

## Features
- **1P Arcade Circuit (4 Bouts)**: Climb the STEM Workbench Ladder from Toast-O-Tron to your official Kit Rival for the Lab Championship Belt, with readable Punch-Out!! telegraphs and between-round corner tips.
- **2P Local Versus**: Head-to-head shared-keyboard matches with all 5 bots unlocked immediately.
- **Interchangeable Head-Swapper**: Mix and match any bot's head onto any chassis, complete with custom Head-Pop gags (flying buttered toast, wobbling rubber plunger, flopping kangaroo ears, snapping antennae, and visor sparks).
- **Hybrid Head-Pop Scoring**: Drain Chassis HP or land an unblocked full-pressure **Hydro-Super Uppercut** to snap your opponent's head backward and flip +1 point on the mechanical tabletop scoreboard. First to **3 Head-Pops (TKO)** or most points across 3 rounds wins.
- **Procedural Web Audio**: Built-in chiptune fight soundtrack and hydraulic/plastic/bell sound effects with mute toggle and `localStorage` persistence.

## Controls
| Action | Player 1 (and 1P Mode) | Player 2 (2P Versus) |
| --- | --- | --- |
| **Dodge (Lean Back)** | `A` *(or `←` in 1P)* | `→` or `L` |
| **Block (Hold Guard)** | `S` *(or `↓` in 1P)* | `↓` or `K` |
| **Jab (Fast)** | `D` *(or `→` in 1P)* | `←` or `J` |
| **Uppercut / Hydro-Super** | `W` *(or `↑` in 1P)* | `↑` or `I` |

On-screen touch controls are also available on touch devices (or via the **Touch Pad** toggle).

## Development & GitHub Pages Deployment
```bash
npm install
npm run dev      # Local dev server
npm run build    # Typecheck + production build to dist/
```

Pushing to `main` automatically deploys to GitHub Pages via `.github/workflows/deploy.yml` (enable **Settings → Pages → Source: GitHub Actions** in your repository).
