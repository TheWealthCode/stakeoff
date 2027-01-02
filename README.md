# StakeOff

Version 0.1.2. Online chess, 8-ball, Connect 4 and checkers with virtual-coin stakes, referral rewards, match chat and dark/light themes. Static pages + one Vercel function, Redis as the only database, no npm dependencies.

## Deploy (GitHub + Vercel)
1. Push this folder to a GitHub repository.
2. In Vercel: **Add New → Project**, import the repository (framework preset: Other, no build command).
3. **Storage** tab: add an Upstash Redis database from the Marketplace and connect it. Leave eviction **off**.
4. **Settings → Environment Variables**: add `SETUP_TOKEN` (16+ random characters). Redeploy.
5. Open `/api/health` — it should show `{"ok":true}`.
6. Create your account, open `/admin.html`, enter the setup token. You are now the administrator. This works once.

## Run locally
    cp .env.example .env    # set REDIS_URL and SETUP_TOKEN
    npm run dev             # http://localhost:3000

## Test
    redis-server --port 6399 --daemonize yes
    npm test                        # WARNING: flushes database 1 on port 6399
    TRANSPORT=rest node --test tests/api.test.js

## Roles
| Role | Can |
|---|---|
| Player | play, stake coins, file disputes |
| Moderator | also review disputes (keep or void a result) |
| Admin | also manage users, coins, roles, reset codes, settings, audit log |

## Game rules
- **Chess:** full rules, checked on the server.
- **8-ball:** 3D top-down table. Ball in hand after fouls, call a pocket for the 8, every break stands. A frame is drawn after 150 shots. Every shot is simulated on the server. three.js (MIT) is bundled in `public/js/vendor`.
- Old unfinished snooker matches are cancelled and their stakes returned the first time they are opened.
- **Connect 4:** four in a row wins; a full board is a draw.
- **Checkers:** capturing is compulsory, multi-jumps continue, kings move one square any way, crowning ends the turn. Draw after 40 moves each with no capture or advance.
- **Referrals:** for 2 months after signing up through a link, half of the fee from each match the new player wins goes to the referrer. Voiding a match takes it back.
- **Leaderboard:** only staked wins count.
- Running out of turn time loses (in chess, a lone king cannot win on time: it is a draw). It is applied the next time either player opens the site.

## Redis keys
`user:{id}`, `email:{email}`, `name:{name}`, `users`, `bal:{id}`, `ledger:{id}`, `notes:{id}`, `session:{hash}`, `reset:{id}`,
`match:{id}`, `matchver:{id}`, `matches:open|all|finished`, `mine:{id}`, `live:{id}`, `dispute:{id}`, `disputes`,
`leaderboard`, `referrals:{id}`, `refearn:{id}`, `chat:{matchId}`, `chatseq:{matchId}`, `stats:referrals`, `settings`, `audit`, `stats:fees`, `admin:claimed`, `rl:{key}`

Coin changes and match results are written in one Lua transaction.

## Limits to know before launch
- **Coins have no money value.** Adding deposits or cash payouts makes this a regulated gaming business: get legal advice and the required licence first. It also needs identity and age checks, which this does not have (18+ is self-declared).
- **Cheating:** moves are validated, but the server cannot tell whether a player is using a chess engine.
- **Redis usage:** an open live match polls every 2.5 s (about 4,300 commands per hour per viewer). Check your plan's limit.
- **Backups:** turn on your provider's backups; Redis holds everything.
- **Multiple accounts:** one person can open several accounts to collect welcome coins or refer themselves. Sign-ups are rate limited per network, but stopping this fully needs phone or identity checks.
- No email sending: password resets use one-time codes issued by an admin.
- Admin user search covers the newest 500 accounts.
