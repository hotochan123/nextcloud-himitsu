# Browser tests (E2E)

Playwright (Chromium) uses Himitsu as people do: the list, the three-step wizard, voting in all seven modes,
results, CSV export, closing, deleting and the admin settings page, on three devices in light and dark. The
factory runs it as the check `e2e`.

```sh
dev/e2e/run.sh                              # own throwaway Nextcloud 34, then all cases (≈ 2.5 min)
HIMITSU_E2E_ONLY=vote,close dev/e2e/run.sh  # some cases only
KEEP=1 dev/e2e/run.sh                       # keep the Nextcloud and Redis containers for a look afterwards
HIMITSU_E2E_URL=http://127.0.0.1:18644 HIMITSU_E2E_ADMIN_PASS=… dev/e2e/run.sh
                                            # against a running factory dev stack (no stack of its own)
```

## Containers

| Container | What |
|---|---|
| `himitsu-e2e-<pid>` | Nextcloud (`IMAGE`, default `nextcloud:34-apache`; the factory check `e2e-35` uses `nextcloud:35.0.1-apache`), SQLite, no published port; the app copied in as the release archive ships it |
| `himitsu-e2e-<pid>-redis` | `redis:7-alpine` (cache, locking, rate limits) |
| `himitsu-e2e-<pid>-browser` | `mcr.microsoft.com/playwright:v1.49.1-jammy`, in the network namespace of the Nextcloud container: it opens `http://localhost` |

All three are removed at the end, also on a red run and on Ctrl-C (`KEEP=1` keeps the first two).
`playwright-core` 1.49.1 (`package-lock.json`, the version of the image) lives in the Docker volume
`himitsu-e2e-node-1.49.1`: the first run fills it with `npm ci` (needs the registry once), later runs are offline.
Nothing is installed in the checkout. Without `js/` bundles the script runs `npm run build` first.

With `HIMITSU_E2E_URL` the script starts no Nextcloud; the browser container uses the host network and opens only
that address. There is no default address: production is never addressed.

## Accounts

The run creates (or, if they exist, gives a new password to) `e2e-owner` and `e2e-voter` (group `e2e-team`) and
`e2e-outsider` (group `e2e-other`) through the provisioning API with the admin account (`HIMITSU_E2E_ADMIN`,
default `admin`). The password is random per run and lives only in the browser container's memory. Each case
deletes the polls it created; the admin access restriction is switched off again at the end of the run. A run
creates at most 14 polls per account (the create rate limit is 30 per hour).

## Cases

| Case | What it checks |
|---|---|
| `wizard` | one poll per mode through the wizard; "Weiter" waits for title, team and two options; the preview shows the ballot of the mode; the API confirms mode, options, limit, threshold, quorum, hidden results |
| `list` | sections and counters, mode and status chips, filters "Von dir" and "Offen für dich", search, a card opens its poll; the voter's chips before and after voting; the outsider sees none |
| `vote` | all seven ballots on laptop, tablet and phone (touch), light and dark: confirm dialog (cancel saves nothing), limit of the multiple choice, results with the expected shares, averages, consent counts and runoff winner, hidden results until closing, no second vote, no account name in the results, outsider on a direct link |
| `close` | closing through the dialog, results afterwards (creator and voter), the folded "Abgeschlossen" section, the CSV (BOM, rows, counts; also a consent poll), deleting |
| `admin` | the admin restricts the app to `e2e-team` ("Gespeichert", stored after reload); the outsider is locked out (page and API) and let in again |
| `layout` | list, wizard steps 1–3, every ballot kind, the confirm dialog, three results (runoff, winner badge, resistance) and the admin page on laptop 1366×768, tablet 820×1180 and phone 390×844, light and dark: nothing runs past the screen sideways, fixed labels (chips, badges, percentages, buttons) never break inside a word, the background follows the scheme; the options include a long compound word |
| `storeshots` | only on request (`HIMITSU_E2E_ONLY=storeshots HIMITSU_E2E_LANGS=en`), not part of the check: the App Store pictures on a laptop 1366×768, light and dark (list, wizard preview, ranked-choice ballot, results), written to `<outputs>/store/<lang>/`; copy them to `docs/screenshots/` (`docs/RELEASE.md`) |

## Languages

Every case runs twice, first in English, then in German: before each pass the run sets the language of all test
accounts (provisioning API) and the browser locale. The cases name visible texts by their English source text
through `tr()` / `trn()` of `lib/harness.mjs`; in the German pass these give the text of `l10n/de.json` (mounted
into the browser container), so a German text the app does not ship turns the case red.

## Output

One line per case and language, `ok <case> [<lang>] (<s> s)` or `FAIL <case> [<lang>]: <first message>`, then
`E2E <ok>/<failed>` over both languages. Exit 0 all
green, 1 a case failed, 2 the stack, the browser, the accounts or the login did not come up. `report.json` and a
screenshot of each page of a red case go to a fresh directory named on stderr (`outputs: …`).

Knobs: `HIMITSU_E2E_ONLY=a,b`, `HIMITSU_E2E_LANGS=en,de` (languages, default both), `HIMITSU_E2E_TIMEOUT` (seconds per case, default 180),
`HIMITSU_E2E_SHOTS=1` (a screenshot at every layout check), `HIMITSU_E2E_SELFTEST=fail` (the first case fails), `=console` (every page logs a Vue warning: each case must fail)
or `=overflow` (an element wider than the screen in each checked page: layout must fail) prove that a red case
turns the run red.
