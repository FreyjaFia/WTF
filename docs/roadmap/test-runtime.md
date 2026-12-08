## Faster Test Runs (.NET, Angular and Playwright) [Planned]

Goal: shorten the time the whole test suite takes, on Pogi's PC and in the GitHub pipeline, without losing coverage.

**Rules that stay:** no flaky tests, no skipped tests, no retries to hide failures, at least 3 Playwright workers, and all
three viewports (375, 820, 1440) still checked where they are checked today.

Docs only so far. Nothing in the code was changed.

### What was measured

Sources: the GitHub Actions runs of 6 Dec and 8 Dec 2026 (job and step times from the Actions API), plus runs in a
4-core cloud box on 8 Dec 2026 (Angular tests with per-file times, .NET tests with per-test times). The e2e per-test
times were not available: the report artifacts could not be downloaded from the cloud box, and the cloud box is not
faster than the laptop for e2e anyway (see `cloud-playwright-trial` in project memory). Getting them is step 1 below.

| Part | Tests | Time in CI | Notes |
| ---- | ----- | ---------- | ----- |
| .NET (`WTF.Tests`) | 4,164 (229 create their own SQL Server database, in 54 files) | 372 s (17 Nov), 513-525 s (6 and 8 Dec) | Slowest job. It gates every build and deploy job (`needs: test-api`). Cloud: 437 s wall for 1,718 s of test time. |
| Angular (vitest) | 4,815 in 288 files | 156-243 s of tests, plus 100-150 s of `npm ci` when the cache misses | Cloud: 104 s. The tests themselves are 75 s, the rest is jsdom start-up per file (setup 54 s, environment 101 s, added up over all files). Biggest file 7 s. |
| Playwright, 4 shards | about 1,130 tests in 107 files | 218-368 s of tests per shard on 6 Dec (298-487 s on the first run), 266-426 s per job, 356-545 s on 8 Dec | Does not gate deploys. Each shard also pays about 16 s container start, 10-18 s browser install check, and the API build, app build and database creation inside `run.sh`. |
| Staging "Deploy SQL Scripts" | | 307-411 s | Reset and seed of the demo data. Not a test, but it is on the deploy path, so it is listed in "Not tests". |

Critical path of a staging deploy today: API tests (about 520 s), then API build (74 s), then Deploy SQL Scripts (about
400 s), then FTP deploy (35 s): roughly 17 minutes. Playwright runs beside it and finishes earlier (6-9 min).

What is already fast, so it is not in the plan: saved sign-in sessions (`global-setup.ts` logs in once per role, tests
start signed in), tests seed their own data through the API and run fully parallel in one database, the app is a static
production-style build (not `ng serve`), no retries, browsers and node_modules and NuGet are cached.

Findings that shape the plan:

1. The .NET time is mostly creating databases. Every `SqlTestDatabase.CreateAsync` runs `EnsureCreatedAsync` (EF builds
   the whole model and the whole schema) and seeds lookups, 229 times. The slowest single tests are 6-9 s and all are
   `*DatabaseTests` (Kitchen, KitchenAlertPush, OrderCustomerName). Per class, `PolicyMatrixTests` (120 s of summed test
   time) and `SubscriptionDatabaseTests` (79 s) lead.
2. Playwright shards are uneven: shard 4 took 218 s and shard 1 took 368 s in the same run. The slowest shard sets the
   time, so the sum of waiting is wasted.
3. All 4 shards each build the API and the app again (about 60-90 s each) although it is the same code.
4. 55 tests loop over `VIEWPORTS` (44 files). Each pass signs in, seeds and loads the page again.
5. Fixed waits: 8 `waitForTimeout` calls. `sale-and-sync.spec.ts:68` waits 8 s, the others 300-400 ms. Fixed waits are
   both slow and a flake risk.
6. One .NET test, `SubscriptionDatabaseTests.TheShopsPlanDecidesItsFeatures_AndAPlanChangeOrEditShowsAtOnce` (line 260-268),
   failed in the cloud run (1 of 4,164, everything else passed). Not investigated yet. Under the no-flaky rule it must be
   understood before this plan is judged, and it needs its own fix, not a retry.

### Options, with estimated savings

Estimates are from the numbers above and not yet proven. Each step re-measures before the next one starts.

**.NET (biggest win, it is the critical path)**

- A. Build the database schema once per test run. Generate the create script once (`Database.GenerateCreateScript()`),
  keep it in a static, and run it for each new test database instead of calling `EnsureCreatedAsync`. Lookups can be
  inserted by one batched script too. Same schema, same tests, no test changes. Estimate: API job 520 s down to about
  300-350 s.
- B. If A is not enough: create one template database per run and make each test database a copy (backup and restore of
  a small database, or create from a template file). Estimate: a further 30-60 s. More moving parts, so only if needed.
- C. Share one database per test class (`IClassFixture`) where the tests already use unique ids. Biggest saving on paper,
  but touches many of the 54 files and risks tests that rely on an empty database. Not recommended unless A and B fall
  short.
- D. Check parallelism: there is no `xunit.runner.json`, so xunit uses one thread per core while the tests mostly wait on
  SQL Server. Trying `maxParallelThreads` of 2x cores is a one-file experiment (estimate 5-15 %). Keep it only if the run
  is stable ten times in a row.
- E. Use `dotnet build` once then `dotnet test --no-build` in CI (the restore and build are about 65 s of the step).
  Estimate: 20-40 s.

**Angular unit tests**

- F. Try `happy-dom` instead of `jsdom` for the vitest environment (and drop the "Could not parse CSS stylesheet"
  workaround in `test-setup.ts` if the noise goes away). Environment start-up is the biggest cost. Estimate: 104 s down
  to about 60-70 s locally, 160-240 s down to about 100-150 s in CI. Risk: a few specs that depend on jsdom behavior need
  small fixes. If the 4,815 tests do not all pass with the same assertions, stay on jsdom.
- G. Keep `isolate: true` (it was set for a real reason: `vi.mock` leaking between files). Do not switch it off for
  speed.
- H. In CI, the cache key says `node20` while Node 22 is used and the frontend install is 100-150 s whenever the cache
  misses. Add `~/.npm` caching (already done by `setup-node` cache) and make the cache key include the Node version, so a
  miss is rare. Estimate: avoids 100-150 s on the runs that miss.

**Playwright, in the pipeline**

- I. Balance the shards. Today a shard is a slice of the test list in file order. Use measured file durations (from
  `results.json`, already uploaded per shard) to give each shard the same total, or use 6 shards instead of 4. Estimate
  with 4 balanced shards: slowest shard 368 s down to about 290 s; with 6 balanced shards about 200 s of tests per
  shard plus overhead, so the whole e2e job is about 4.5 minutes instead of 6-9. Cost: more runner minutes (the repo is
  public, so Actions minutes are free; check the concurrency limit of the plan).
- J. Build the API and the app once, in one job, and upload them as an artifact that every shard downloads (`run.sh`
  gets a `--prebuilt` switch). Estimate: 60-90 s off every shard. The build jobs for staging and production already
  build the same code; the Release API build can be shared with `build-api-staging` too.
- K. Keep workers at 4 per shard on the 4-core runner (never fewer than 3). Do not raise them: the runner also hosts SQL
  Server and the API.
- L. Run the browser tests only after `test-api` and `test-frontend` start passing? No: they run in parallel today and
  that is the faster choice. Leave as is.

**Playwright, in the test code (also helps the PC)**

- M. Replace the 8 fixed waits with conditions (an expect, a response wait, or a route check). `sale-and-sync` alone
  saves 8 s per run. Also removes a flake risk.
- N. Viewport loops: keep 375, 820 and 1440 for every test that checks layout, but sign in, seed and open the page once,
  then call `page.setViewportSize` for the three sizes and assert after each one. Only do this where the test is a pure
  layout check (the data does not change per viewport); tests with different behavior per viewport (for example the
  mobile bottom bar actions) stay as separate tests. Estimate: those 55 tests drop by about a third, about 20-40 s of
  CPU per shard.
- O. Local runs on the PC: `run.ps1` rebuilds the API and the app every time. Skip a build when the source hash did not
  change since the last run, and offer `-Only <folder>` runs (the `test:*` npm scripts already do this). Estimate: 1-2
  minutes per local run when only tests changed.
- P. Add a "slowest 20 tests and files" printout to the CI summary (the Playwright json reporter already writes the
  data), so slowness is seen the day it appears.

**Not tests, but on the same path**

- Q. Deploy SQL Scripts (Staging) takes 307-411 s for reset and seed. Worth its own look (batching inserts, skipping
  unchanged tables). Out of scope here; a separate thread should measure it.
- R. Do not skip tests by changed path (for example no frontend tests when only the API changed). The saving is real
  but the shared calculation cases (`calculation-cases.json`) connect both sides, and a skipped test breaks the rules.

### Recommended order

1. Measure e2e: download the `e2e-report-shard-*` artifacts (Pogi's browser, or a thread with GitHub artifact access), list the slowest 20 files and tests, and turn on P so it stays visible. Also find the cause of the `SubscriptionDatabaseTests` failure (finding 6) before anything else changes timing. No savings yet.
2. A (schema once per run) plus E (build once, `--no-build`). Largest and safest. Expected API job 520 s to about 300 s.
3. I and J together (balanced shards or 6 shards, one shared build). Expected e2e job 6-9 min to about 4-5 min.
4. M (fixed waits) and N (viewport loops), one folder at a time, each run ten times in a row to prove no flakes.
5. F (happy-dom trial) and H (cache key). Keep only if every Angular test passes unchanged.
6. D, then B only if A fell short. O for the PC at any point.

Expected result if all of 2-5 land: tests gate in about 5 minutes instead of about 9 (API job about 300 s, frontend about 120 s),
the e2e job in about 4-5 minutes, and the staging deploy path about 3-4 minutes shorter.

### Risks

- Template or shared databases can hide ordering bugs between tests. A keeps each test on its own fresh database, so it
  does not have this risk; B and C do.
- Fewer or faster waits can expose real timing bugs. That is a good outcome, but those tests get fixed, not retried.
- happy-dom differs from jsdom in layout and event details. The trial is judged on all tests passing unchanged.
- More shards means more runners at once and more reports to read. Merge the shard reports into one (`playwright merge-reports`) if it gets noisy.
- Every change is judged by ten clean runs in a row in CI, never one green run.

### Questions and the recommended choice

1. Start with measuring only, or go straight to A and E? Recommend measuring (step 1) and doing A and E in the same
   task, because A and E do not depend on the e2e numbers.
2. 4 balanced shards or 6 shards? Recommend 6, since the repo is public and runner minutes are free; go back to 4 if
   the runner limit gets in the way.
3. Try happy-dom? Recommend yes as a trial on its own branch, kept only when all 4,815 tests pass unchanged.
4. Share one database per .NET test class (C)? Recommend no, for now.
5. Make the e2e job a requirement for deploys? Pogi decided no (8 Dec 2026): it stays outside `needs` as today.
6. Merge all viewport passes into one page (N)? Recommend yes for pure layout checks only, and keep the three sizes.

### Status

- 8 Dec 2026: plan written from CI timings and cloud runs.
- 8 Dec 2026: first round built on the hotfix branch (not yet seen in GitHub Actions):
  - **.NET database drops (new, found while measuring).** Timing each step of a test database showed the real cost: the
    drop takes a steady 3 s (`SET SINGLE_USER ... DROP`), every test waited for it, while building the schema takes
    0.6-0.9 s. The drop now runs in the background and the run waits for unfinished drops at exit (leftovers are still
    cleaned by the stale-database sweep). Full suite in the 4-core cloud box: 7m21s down to 5m12s. A subset of 29
    database tests went from 70 s to 24 s. The machine is now CPU-bound (user time 6m43s of 5m15s wall), so the next gains
    need less work per test, not less waiting.
  - **Option A (schema once) was tried and dropped:** no measurable change (70 s vs 69 s on the subset), so it was not kept.
  - **Option J and I (CI):** a new `build-e2e` job builds the API and the app once; the shards download them
    (`E2E_PREBUILT=1`, `E2E_APP_DIST` in `run.sh`), and there are 6 shards instead of 4. Checked locally with the
    prebuilt switch on the hotfix's new notification and customer-order specs (40 passed). In the cloud box the API build
    takes about 10 s and the app build about 16 s when warm, so the saving per shard is probably 30-60 s, not the 60-90 s
    first estimated. The shard split is still by test order, not by measured time.
  - **Option H:** the Node cache key now says `node22`.
  - **Option E (`--no-build`) skipped:** `dotnet test` builds once anyway, so there is nothing to save.
  - **Option F (happy-dom) tried, not adopted.** All specs passed except 12 tests in 6 files, and the Angular run went from
    104 s to 82 s (about 20 %, 35-50 s in CI). happy-dom also tries real network connections for calls the specs do not
    mock (about 1,100 refused connections in the log), which makes a spec's result depend on the network. The frontend job
    is not on the critical path (the API job is), so the gain is small for the risk. Revisit if the Angular job becomes the
    slowest.
  - **M and N (fixed waits, viewport loops) not done yet.** They need the per-test e2e times from step 1 to pick the
    worth-it ones, and they touch spec files the notification and customer-order threads are changing. The one 8 s wait
    (`sale-and-sync`) is a deliberate "nothing extra happens" wait, not a plain delay. The 400 ms waits are settle times
    before screenshots.
- Open: one deadlock seen once in 4 full runs in `OrderStockDatabaseTests.StockIn_WhileSalesComplete_KeepsEveryChange`
  (SQL Server chose a deadlock victim in a plain read inside a sale while stock-ins raced). Looked at on 8 Dec 2026 and
  not reproduced: 12 runs of the test alone, 18 runs of its whole class under load (6 copies at once, with SQL Server's
  deadlock trace on), and 6 runs of a 5x heavier copy of the race (25 sales against 25 stock-ins) all passed. The stock
  code takes the stock row first in every path, so no lock-order mistake showed up by reading it either. It most likely
  needs the whole suite's load. Nothing was changed for it: a retry would hide it and a guess would not be a fix. If it
  shows again in GitHub, the failing run's log names the statements, and the next step is to turn on the deadlock trace
  (`DBCC TRACEON(1222, -1)`) in that job. The earlier `SubscriptionDatabaseTests` failure is fixed by the hotfix branch (the
  test passes three times in a row on top of it).
