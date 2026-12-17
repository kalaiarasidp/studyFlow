# StudyFlow

StudyFlow helps students decide what to study and when. Add assignments with deadlines and time estimates, then tell it when you’re free. StudyFlow builds a study calendar around those hours and shows how much work still needs a slot.

If you miss a session or study for less time than planned, the app can rebuild the rest of your schedule. Changes appear in other open tabs, and the analytics page shows where your study time went.

## Run it locally

You’ll need Node.js 24 with npm and a running MongoDB instance. You can use MongoDB on your machine or a MongoDB Atlas connection string.

**1. Start the backend**

Open a terminal at the repository root to install the backend dependencies.

```powershell
cd backend
Copy-Item .env.example .env
npm ci
```

Set `MONGO_URI` and replace the placeholder `JWT_SECRET` in `backend/.env` with a long random value. Keep `CLIENT_URL=http://localhost:5173` for the default frontend address. Start the server once those values are set.

```sh
npm run dev
```

The API runs at `http://localhost:5000`. You can check it at `http://localhost:5000/api/health`.

**2. Start the frontend**

Use a second terminal at the repository root for the frontend.

```powershell
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

If you’re using Bash or Zsh, use `cp .env.example .env` in place of `Copy-Item .env.example .env` in each folder. Open [StudyFlow on localhost](http://localhost:5173) and create an account.

## Try a study plan

1. In **Availability**, set your time zone and add a few study windows for the week.
2. In **Tasks**, add two assignments with different deadlines. Open **Calendar** to see how they fit. Try shortening an availability window to see which task needs more time.
3. Open **Calendar** in a second tab. Change a task’s deadline or mark a session missed in the first tab and watch the schedule update in the second.
4. Record the minutes you actually studied. In **Analytics**, compare study time by subject, task completion, and how closely your sessions matched the plan.

To explore the charts with data already in them, run `npm run seed` from `backend` against a local demo database. This replaces the sample account’s data with three upcoming tasks and six days of fictional study activity. Sign in locally as `demo@studyflow.app` with `Password123!`.

## How the scheduler works

StudyFlow adapts **Earliest Deadline First (EDF)** to a weekly study calendar. It converts recurring study hours into dated slots in the student’s time zone. For each slot, it tries the eligible task with the nearest deadline. For equal deadlines, it considers task priority first, then remaining study time.

The engine splits larger tasks, tries to avoid leaving a fragment shorter than the minimum session length, and accounts for breaks and daily study limits. When the plan is regenerated, completed sessions and sessions already underway still count toward the day’s available study time. If an assignment needs another 30 minutes, the calendar shows that shortfall so the student can adjust their availability or estimate.

EDF is a greedy heuristic. A shortfall means this plan left work unscheduled. Other arrangements of the same study hours may fit more work. [Scheduler source](backend/src/services/scheduler/edfScheduler.js)

## How the app is built

```mermaid
flowchart LR
  Browser["React app"] -->|"REST API with JWT"| Server["Node.js and Express"]
  Server --> Scheduler["EDF scheduler"]
  Server --> Database[("MongoDB")]
  Server -->|"Socket.IO updates"| Browser
```

| Part | What it does |
| --- | --- |
| React, Vite, and Tailwind CSS | Task forms, weekly availability, the calendar, and a dashboard with Recharts visualizations. [Frontend source](frontend/src) |
| Node.js, Express, and MongoDB | User accounts, JWT authentication, task and session APIs, schedule versions, and analytics queries. [API routes](backend/src/routes) |
| Socket.IO | Sends task, schedule, session, and notification updates to authenticated tabs for the same account. [Socket server](backend/src/sockets/index.js) |

**Scheduler performance** in Analytics shows how long the scheduling calculation took. The measurement excludes database writes and network time.

## Run the checks

| Folder | Commands |
| --- | --- |
| `backend` | `npm run test:all` runs scheduler, API, session, analytics, and Socket.IO checks. The integration suite mocks database operations. |
| `frontend` | `npm run lint` checks the frontend and `npm run build` creates the production bundle. |

## Deployment notes

Run the API with `npm start` from `backend` on a host that supports long-lived Socket.IO connections. Set `MONGO_URI`, `JWT_SECRET`, and `CLIENT_URL` in the backend environment. Set `CLIENT_URL` to the exact frontend origin, including `https://`.

Set `VITE_API_BASE_URL` to the public API address ending in `/api` before building the frontend. Serve `frontend/dist` and configure your static host to fall back to `index.html` for routes such as `/calendar`.

Use a MongoDB replica set for database transactions. Standalone MongoDB is supported for local development, where recovery depends on separate writes and a lock within one Node process.
