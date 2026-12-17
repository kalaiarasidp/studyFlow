# StudyFlow

StudyFlow is a full-stack study planner that turns assignments, deadlines, and weekly availability into a study calendar. A student enters how long each task will take and when they can study. The app plans sessions around those hours and flags any work it couldn’t fit before a deadline.

The plan changes as the student’s week changes. Logging a shorter session or marking one missed can trigger a new plan for the remaining work. Open tabs sync automatically, and the dashboard shows how planned study compares with what the student actually did.

[How scheduling works](#how-scheduling-works) · [Run it locally](#run-it-locally) · [Try it out](#try-it-out)

## What I built

- **A full-stack study planner.** React provides task management, a weekly availability editor, and a calendar with daily and weekly views. A Node.js and Express REST API stores tasks and sessions in MongoDB. JWT authentication keeps each student’s data scoped to their account.
- **A constraint-aware scheduling engine.** Earliest Deadline First (EDF) decides which task to try next. The engine also splits larger tasks, accounts for breaks and daily study limits, and reports how much time still needs a slot. Regeneration keeps completed history and respects sessions already underway.
- **Live updates and analytics.** Socket.IO keeps open tabs in sync when tasks, schedules, or sessions change. The analytics dashboard tracks study time by subject, completion trends, deadline success, and schedule generation time.

## How scheduling works

The scheduler converts recurring study hours into dated slots in the student’s time zone. It walks those slots in order and tries the eligible task with the earliest deadline. If deadlines match, it considers task priority and then remaining study time. It splits work into sessions that fit each slot and uses any remaining minutes to calculate a shortfall.

For example, suppose you’re free from 18:00 to 20:00, prefer 50-minute sessions, and take a 10-minute break between blocks. Your calculus assignment needs 80 minutes and is due at 20:45. Your history essay needs 50 minutes and is due at 21:00.

| Time | Session |
| --- | --- |
| 18:00–18:50 | Calculus |
| 19:00–19:30 | Calculus |
| 19:40–20:00 | History essay |

Calculus fits in full. The essay still needs 30 minutes, which the calendar shows so you can add study time or revise the estimate.

EDF is a greedy heuristic, so a shortfall describes the plan it found. Another arrangement may fit more work. The scheduling algorithm runs independently of Express and MongoDB, which lets the tests exercise the same logic the app uses to build a calendar. [EDF engine](backend/src/services/scheduler/edfScheduler.js) · [Scheduler tests](backend/tests/scheduler.test.js)

## How the app is built

```mermaid
flowchart LR
  UI["React app"] -->|"REST with JWT"| API["Node.js and Express"]
  API --> Scheduler["EDF scheduler"]
  API --> DB[("MongoDB")]
  API -->|"Socket.IO updates"| UI
```

| Part | What it does |
| --- | --- |
| React, Vite, Tailwind CSS, and Recharts | Provides task forms, availability settings, the calendar, and charts. [Frontend source](frontend/src) |
| Node.js, Express, and MongoDB | Handles accounts, JWT authentication, REST APIs, schedule versions, and analytics queries. [API routes](backend/src/routes) |
| Socket.IO | Sends task, schedule, session, and notification changes to open tabs for the authenticated account. [Socket server](backend/src/sockets/index.js) |

Schedule generation time measures the scheduler calculation. Socket.IO delivers the update after the API saves the plan.

## Run it locally

You’ll need Node.js 24 with npm and a running MongoDB instance. A local MongoDB instance or a MongoDB Atlas connection string works.

### 1. Start the backend

From the repository root, run the following in PowerShell.

```powershell
cd backend
Copy-Item .env.example .env
npm ci
```

In `backend/.env`, set `MONGO_URI` and replace the placeholder `JWT_SECRET` with a long random value. Keep `CLIENT_URL=http://localhost:5173` if you’re using the default frontend address.

```sh
npm run dev
```

The API runs on port 5000. Check it at [`/api/health`](http://localhost:5000/api/health).

### 2. Start the frontend

Open a second terminal at the repository root.

```powershell
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

On Bash or Zsh, use `cp .env.example .env` in place of `Copy-Item .env.example .env` in each folder. Open [StudyFlow on localhost](http://localhost:5173) and create an account.

## Try it out

1. In **Availability**, set your time zone and add a few study windows for the week.
2. In **Tasks**, add two assignments with different deadlines and time estimates. Open **Calendar** to see how they fit.
3. Open **Calendar** in a second tab. Move a task’s deadline earlier or mark a session missed in the first tab. Watch the plan update in the second.
4. Record the minutes you studied, then open **Analytics** to see time by subject, completion trends, deadline success, and schedule generation time.

To see the charts with sample data, run `npm run seed` from `backend` against a local demo database. The seed replaces the sample account’s data with three upcoming tasks and six days of fictional study activity. Sign in locally with `demo@studyflow.app` and `Password123!`.

## Development checks

| Run from | Command | What it checks |
| --- | --- | --- |
| `backend` | `npm run test:all` | Scheduling, API routes, session tracking, analytics, notifications, and sockets. The integration suite mocks database operations. |
| `frontend` | `npm run lint` | Frontend lint rules. |
| `frontend` | `npm run build` | Builds the production frontend into `frontend/dist`. |

## Deployment

Run the backend with `npm start` on a host that supports long-lived Socket.IO connections. Set `MONGO_URI`, `JWT_SECRET`, and `CLIENT_URL` in the backend environment. Use your exact frontend origin for `CLIENT_URL`.

Before building the frontend, set `VITE_API_BASE_URL` to the public backend URL ending in `/api`. Serve `frontend/dist` and configure your static host to serve `index.html` for routes like `/calendar`. Use a MongoDB replica set if you want schedule writes to use transactions.
