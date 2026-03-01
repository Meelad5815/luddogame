# Luddu Royale

A modern full-stack Ludo game starter app with:

- Real-time multiplayer rooms (2–4 players) via Socket.IO
- Quick match queue + room code join
- AI mode (`basic`, `medium`) with server-authoritative turns and dice
- Core Ludo logic (safe squares, capture, extra turn on 6, home progression, win condition)
- In-game chat
- JWT auth endpoints + Google login API stub
- Profile + leaderboard APIs using MongoDB models (User/Match)
- Responsive mobile-friendly UI, dice animation, sound effect toggle-ready state

## Stack

- Node.js + Express + Socket.IO
- MongoDB + Mongoose
- Vanilla JS frontend (served from `public/`)

## Run locally

```bash
npm install
cp .env.example .env
npm run dev
```

Then open http://localhost:3000.

## Environment

- `PORT=3000`
- `JWT_SECRET=replace-me`
- `MONGO_URI=mongodb://localhost:27017/luddu` (optional; app still runs in memory for gameplay)

## API routes

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/google`
- `GET /api/profile` (Bearer token)
- `GET /api/leaderboard`

## Socket events

- `create_room`, `join_room`, `quick_match`
- `start_game`, `start_ai_game`
- `roll_dice`, `move_token`
- `chat_message`

## Notes

This implementation emphasizes a clean, extensible architecture and can be expanded with:

- full OAuth verification flow,
- richer board rendering with full home lanes,
- persistent live room recovery,
- production-grade matchmaking and anti-cheat.
