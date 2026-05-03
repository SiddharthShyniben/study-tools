# Study Scheduler

A statechart-based study planner for JEE 2027. Replaces rigid time-block schedules with a reactive, event-driven flow. Ask it what to do next; it tells you based on what you've done, how long you've been doing it, and how you're feeling.

---

## How it works

The scheduler is a parallel statechart with two concurrent regions:

- **Balance** — tracks time spent per category (theory, practice, flashcards, maintenance) against target ratios. Decides the category of your next session.
- **Health** — tracks energy level and productive-day streak. Modulates what the balance region is allowed to recommend.

An activity selector function sits outside the machine and converts the balance region's output into a concrete `ActivityDescriptor` — what to do, what ends it, and how long the wall-clock ceiling is.

There is no chapter data, no mastery scores, no Notion integration. The machine tracks time and state only. You carry the domain knowledge.

---

## Setup

**Prerequisites:** Node.js 18+

```bash
git clone <repo>
cd study-scheduler
npm install
npm run build
```

**Make the CLI globally available:**

```bash
npm link
# or: alias study="node /path/to/study-scheduler/dist/cli/index.js"
```

**Initialise your data directory:**

```bash
study init
```

This creates `~/.study-scheduler/` with `config.json` and `state.json`.

---

## Syncing across devices

Put the data directory in iCloud, Dropbox, or a git repo. Then point the CLI at it:

```bash
# In your shell config (.zshrc / .bashrc)
export STUDY_STATE_PATH="$HOME/Library/Mobile Documents/com~apple~CloudDocs/study-scheduler"
```

On mobile (iOS: a-Shell, Android: Termux), install Node.js and set the same environment variable. All devices read and write the same two files.

---

## Daily workflow

```
study what-next     # See what to do
study start         # Launch the foreground timer
                    # p = pause, r = resume, d = done, a = abandon
study status        # Check time distribution and health at any time
```

**Typical day:**

1. Open terminal. Run `study what-next`. Flashcards always appear first if not done for the day.
2. Run `study start`. Timer runs in the foreground.
3. When done, press `d`. Time is committed automatically.
4. Repeat. The machine tracks your distribution and pushes toward targets over time.

**If your terminal closes mid-session**, the next command you run will detect the orphaned session and prompt you to resume, mark done, or abandon.

---

## Offline study

For sessions away from your device:

```bash
study log theory 90        # 90 minutes of theory
study log practice 45      # 45 minutes of practice
study log flashcards 20    # 20 minutes of flashcards
study log maintenance 30   # 30 minutes of maintenance
```

Single entries are capped at `declarativeLogCapHours` (default: 4h) as a sanity check.

---

## Commands

| Command | Description |
|---|---|
| `study init` | Initialise data directory |
| `study what-next` / `study wn` | Resolve and display next activity |
| `study start` | Begin session with foreground timer |
| `study abandon` | Discard current session |
| `study log <category> <minutes>` | Declarative log for offline study |
| `study health tired` | Flag fatigue — no new theory today |
| `study health sick` | Flag sick — review flashcards only |
| `study health clear` | Clear health flag |
| `study rest` | Acknowledge a rest day |
| `study status` | Full state summary |

---

## Configuration

Edit `~/.study-scheduler/config.json` to adjust any threshold. Changes take effect immediately — no rebuild needed.

```json
{
  "phase": "theory-heavy",
  "productiveDayMinHours": 7,
  "timeCeilingHours": 3,
  "declarativeLogCapHours": 4,
  "deficitTolerancePct": 8,
  "streakRestDayAfter": 6,
  "targetRatios": {
    "theory": 45,
    "practice": 30,
    "flashcards": 15,
    "maintenance": 10
  }
}
```

| Key | Default | Meaning |
|---|---|---|
| `phase` | `theory-heavy` | Machine definition to load |
| `productiveDayMinHours` | `7` | Hours of verified time to count as a productive day |
| `timeCeilingHours` | `3` | Wall-clock ceiling before a health-check prompt fires |
| `declarativeLogCapHours` | `4` | Max hours a single `study log` entry can claim |
| `deficitTolerancePct` | `8` | How far below target before a category is considered in deficit |
| `streakRestDayAfter` | `6` | Productive days in a row before a rest day is suggested |
| `targetRatios` | see above | Must sum to 100 |

---

## Health states

| State | How to enter | Effect |
|---|---|---|
| Nominal | Default | No restriction |
| Fatigued | `study health tired` | No new theory; flashcards + practice only. Clears next day. |
| Sick | `study health sick` | Flashcard review only; quota halved. Clears with `study health clear`. |
| Rest day | Auto after streak | No study suggested. Clears with `study rest`. |

---

## Phase transitions

Each study phase (theory-heavy, revision, mock-test) is a separate machine definition in `src/machine/`. To transition:

1. Write the new machine definition: `src/machine/<phase-name>.ts`
2. Update `config.json`: `"phase": "<phase-name>"`
3. **Context does not carry over** — the new phase starts with a fresh time distribution. This is intentional: balance ratios are phase-relative.

The CLI and runtime are phase-agnostic. Only `config.json` and the machine file change.

---

## Design notes

- **No server.** State is a flat JSON file. Sync is your existing cloud storage.
- **Atomic writes.** The state file is written via temp file → rename. A crash mid-write never corrupts state.
- **Checkpoint every 60s.** If the timer process dies, you lose at most 60 seconds of accumulated time.
- **PID tracking.** Every timer process writes its PID to state. Any subsequent command detects if that PID is dead and prompts for resolution before proceeding.
- **Declarative log cap.** A single `study log` entry cannot exceed `declarativeLogCapHours`. This prevents accidental or systematic over-reporting from corrupting ratio tracking.
- **Event log.** Every event is appended to `state.json` with a timestamp. This is for auditability only — the scheduler does not use it.
